import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { modulOrnekVerileriniKesfet, ornekVeriYukle } from '#cekirdek/ornek-veri.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { SIFIRLAMA_SURE_MS, sifirlamaKapsami, yedekAdi } from './kurallar.ts';
import { sifirlamaTestAnahtariKoy } from './sifirlama-izni.ts';
import { sifirdanBaslat } from './sorgular.ts';

// Örnek veriyle sıfırlama (3433): ertelenmiş kısıtlı tablolar (rota adımı, iş emri sırası, stok defteri) doluyken
// sıfırlama hatasız biter; istasyona bağlı konumun stok hareketi konumdan önce gider.
const PAROLA = 'dogru-parola-1';
// Sıfırlama tek deyimdir ve isteğin sorgu sınırıyla koşar; sekiz dosyanın aynı veritabanında koştuğu CI'da örnek veriyle de 10 sn'yi
// aşabilir. Bu dosya sınırı değil işlevin doğruluğunu ölçer: sınır yalnız bu dosyanın bağlantılarında uzar.
const SORGU_SURESI_MS = '60000';

class GeriAl extends Error {}

// 3728: test kendi anahtar çiftini üretir.
const anahtar = generateKeyPairSync('ed25519');

describe('sıfırdan başla örnek veriyle (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici = '';
  let yoneticiId = 0;
  let dizin = '';
  const oncekiSorguSuresi = process.env['TMIV2_PG_SORGU_SURE_MS'];
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const say = async (t: string) => (await o().sahip.tek<{ n: number }>(`SELECT count(*)::int AS n FROM "${t}"`))!.n;
  const ertelenebilirDolu = async () => (await o().sahip.sorgu<{ t: string }>(
    `SELECT DISTINCT c.conrelid::regclass::text AS t FROM pg_constraint c
      WHERE c.condeferrable AND c.condeferred AND c.connamespace = current_schema()::regnamespace ORDER BY 1`))
    .map((r) => r.t);

  before(async () => {
    dizin = await mkdtemp(path.join(tmpdir(), 'tmiv2-sifirlama-ornek-'));
    process.env['TMIV2_YEDEK_DIZINI'] = dizin;
    process.env['TMIV2_YEDEK_ANAHTARI'] = Buffer.alloc(32, 7).toString('base64');
    sifirlamaTestAnahtariKoy(anahtar.publicKey.export({ type: 'spki', format: 'pem' }).toString());
    process.env['TMIV2_PG_SORGU_SURE_MS'] = SORGU_SURESI_MS;
    ortam = await testVeritabaniKur('ayarlar_sifirlama_ornek');
    await ornekVeriYukle(ortam.vt, await modulOrnekVerileriniKesfet(), { ortam: 'gelistirme', bildir: () => undefined });
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN Yönetici', kullaniciAdi: 'sifirlayan', parola: PAROLA }));
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'sifirlayan', parola: PAROLA } });
    assert.equal(g.statusCode, 200, g.body);
    yonetici = String(g.headers['set-cookie']).split(';')[0] ?? '';
  });
  after(async () => {
    await ortam?.kaldir();
    if (dizin !== '') await rm(dizin, { recursive: true, force: true });
    delete process.env['TMIV2_YEDEK_DIZINI'];
    delete process.env['TMIV2_YEDEK_ANAHTARI'];
    sifirlamaTestAnahtariKoy(null);
    if (oncekiSorguSuresi === undefined) delete process.env['TMIV2_PG_SORGU_SURE_MS'];
    else process.env['TMIV2_PG_SORGU_SURE_MS'] = oncekiSorguSuresi;
  });

  test('örnek veri ertelenmiş kısıtlı tabloları ve istasyon konumundaki stok hareketini doldurur', async () => {
    for (const t of ['rota_adimi', 'uretim_emirleri_is_emri', 'stok_hareketi', 'stok_bakiye']) assert.ok(await say(t) > 0, `${t} boş`);
    assert.ok((await ertelenebilirDolu()).includes('rota_adimi'));
    const n = (await o().sahip.tek<{ n: number }>(
      'SELECT count(*)::int AS n FROM stok_hareketi h JOIN stok_konum k ON k.id IN (h.kaynak_konum_id, h.hedef_konum_id) WHERE k.istasyon_id IS NOT NULL'))!.n;
    assert.ok(n > 0, 'istasyon konumunda hareket yok');
  });

  test('kullanıcılar ve tanımlar kalsın: işlev hatasız biter (işlem geri alınır)', async () => {
    const k = sifirlamaKapsami({ kullanicilar: true, tanimlar: true });
    let sonuc: Awaited<ReturnType<typeof sifirdanBaslat>> | null = null;
    await assert.rejects(o().vt.tx(async (db) => {
      sonuc = await sifirdanBaslat(db, { kalan: k.kalan, kismi: k.kismi, kullanicilar: true, yoneticiId }, SIFIRLAMA_SURE_MS);
      throw new GeriAl();
    }), GeriAl);
    assert.ok(sonuc !== null && (sonuc as { tablolar: Record<string, number> }).tablolar['rota_adimi']! > 0, JSON.stringify(sonuc));
    assert.ok(await say('rota_adimi') > 0, 'geri alınan işlem bir şey silmez');
  });

  test('şablonun yazdığı istasyon, makine ve firma silinince şablon adımı ve fason işareti kalır (işlem geri alınır)', async () => {
    const k = sifirlamaKapsami({ kullanicilar: true, tanimlar: false });
    let kalan: unknown[] = [];
    await assert.rejects(o().vt.tx(async (db) => {
      const sablon = (await db.tek<{ id: number }>("INSERT INTO rota_sablonu (ad) VALUES ('ORN sıfırlama') RETURNING id"))!.id;
      await db.sorgu(
        `INSERT INTO rota_sablon_adimi (sablon_id, sira, operasyon_tipi_id, ad, istasyon_id, makine_id, islem_suresi_dk, fason, fason_firma_id, termin_gun)
         SELECT $1::int, 1, 1, 'İst', (SELECT min(id) FROM istasyon), NULL::int, 2, false, NULL::int, NULL::int
         UNION ALL SELECT $1, 2, 1, 'Mak', NULL, (SELECT min(id) FROM makine), 3, false, NULL, NULL
         UNION ALL SELECT $1, 3, 1, 'Fas', NULL, NULL, NULL, true, (SELECT min(id) FROM musteri_tedarikci_firma), 7`, [sablon]);
      assert.equal((await db.tek<{ n: number }>('SELECT count(*)::int AS n FROM rota_sablon_adimi WHERE sablon_id = $1 AND num_nonnulls(istasyon_id, makine_id, fason_firma_id) = 1', [sablon]))!.n, 3);
      await sifirdanBaslat(db, { kalan: k.kalan, kismi: k.kismi, kullanicilar: true, yoneticiId }, SIFIRLAMA_SURE_MS);
      kalan = await db.sorgu(`SELECT ad, istasyon_id AS ist, makine_id AS mak, islem_suresi_dk::float AS islem, fason, fason_firma_id AS firma, termin_gun AS termin
        FROM rota_sablon_adimi WHERE sablon_id = $1 ORDER BY sira`, [sablon]);
      throw new GeriAl();
    }), GeriAl);
    assert.deepEqual(kalan, [
      { ad: 'İst', ist: null, mak: null, islem: 2, fason: false, firma: null, termin: null }, { ad: 'Mak', ist: null, mak: null, islem: 3, fason: false, firma: null, termin: null },
      { ad: 'Fas', ist: null, mak: null, islem: null, fason: true, firma: null, termin: 7 },
    ]);
  });

  // Süre sınırı yalnız sıfırlama transaction'ında değişir; aşılınca sunucu ifadeyi keser, işlem bütünüyle geri döner.
  test('sıfırlamanın kendi süre sınırı aşılırsa 57014 ile kesilir, hiçbir satır silinmez', async () => {
    const once = await say('rota_adimi');
    const k = sifirlamaKapsami({ kullanicilar: false, tanimlar: false });
    await assert.rejects(o().vt.tx((db) => sifirdanBaslat(db, { kalan: k.kalan, kismi: k.kismi, kullanicilar: false, yoneticiId }, 1)),
      (h: unknown) => (h as { code?: unknown }).code === '57014');
    assert.equal(await say('rota_adimi'), once);
  });

  test('kullanıcılar kalmasın: silinen her satır bir kez ve doğru başlıkta sayılır (işlem geri alınır)', async () => {
    const once = new Map<string, number>();
    for (const t of ['rota_adimi', 'stok_hareketi', 'stok_bakiye', 'uretim_emirleri_is_emri']) once.set(t, await say(t));
    const k = sifirlamaKapsami({ kullanicilar: false, tanimlar: false });
    let sonuc: Awaited<ReturnType<typeof sifirdanBaslat>> | null = null;
    await assert.rejects(o().vt.tx(async (db) => {
      sonuc = await sifirdanBaslat(db, { kalan: k.kalan, kismi: k.kismi, kullanicilar: false, yoneticiId }, SIFIRLAMA_SURE_MS);
      throw new GeriAl();
    }), GeriAl);
    const r = sonuc as unknown as { tablolar: Record<string, number>; cozulen: Record<string, number> };
    // İstasyon konumundaki hareketler daldan, ötekiler sıralı silmeden gelir; ikisi toplanır, çözülen başlığına düşmez.
    for (const [t, n] of once) {
      assert.equal(r.tablolar[t], n, `${t}: ${JSON.stringify(r)}`);
      assert.equal(r.cozulen[t], undefined, t);
    }
    assert.ok((r.cozulen['stok_konum'] ?? 0) > 0, 'istasyon konumu kalan tablodan çözülür');
  });

  // Canlıdaki iki hata (3464): PIN'li kişi girişsiz kalamıyordu (23514); aynı emrin iki refakat partisi, silme sırası için
  // refakat bağı boşaltılınca stok_parti_emir_tek'e çarpıyordu (23505). Dört seçenek birleşimi de hatasız biter.
  for (const kullanicilar of [true, false]) for (const tanimlar of [true, false]) {
    test(`PIN'li kişiler ve aynı emrin iki refakat partisiyle: kullanıcılar ${kullanicilar ? 'kalsın' : 'kalmasın'}, tanımlar ${tanimlar ? 'kalsın' : 'kalmasın'} (işlem geri alınır)`, async () => {
      const k = sifirlamaKapsami({ kullanicilar, tanimlar });
      let sonuc: Awaited<ReturnType<typeof sifirdanBaslat>> | null = null;
      let kisiler: { yonetici: boolean; girisli: boolean; pinli: boolean; belirlenecek: boolean }[] = [];
      await assert.rejects(o().vt.tx(async (db) => {
        const pinli = await db.tek<{ n: number }>("SELECT count(*)::int AS n FROM kisi WHERE pin_ozeti IS NOT NULL AND id <> $1", [yoneticiId]);
        assert.ok(pinli!.n > 0, 'örnek veride PIN\'li kişi yok');
        await db.sorgu(
          `UPDATE kisi SET pin_ozeti = parola_ozeti, pin_belirlenecek = true
            WHERE id = (SELECT min(id) FROM kisi WHERE kullanici_adi IS NOT NULL AND pin_ozeti IS NULL AND id <> $1)`, [yoneticiId]);
        const ilk = await db.tek<{ malzeme_id: number; uretim_emri_id: number; acan_kisi_id: number }>(
          'SELECT malzeme_id, uretim_emri_id, acan_kisi_id FROM stok_parti WHERE refakat_partisi_id IS NOT NULL ORDER BY id LIMIT 1');
        assert.ok(ilk, 'örnek veride refakat partili lot yok');
        const r = await db.tek<{ id: number }>(
          `INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, acan_kisi_id)
           SELECT $1, max(sira) + 1, $2, $3 FROM stok_refakat_partisi WHERE uretim_emri_id = $1 RETURNING id`,
          [ilk.uretim_emri_id, ilk.malzeme_id, ilk.acan_kisi_id]);
        await db.sorgu(
          "INSERT INTO stok_parti (malzeme_id, uretim_emri_id, acan_kisi_id, lot_no, refakat_partisi_id) VALUES ($1, $2, $3, 'ORN-LOT-3464', $4)",
          [ilk.malzeme_id, ilk.uretim_emri_id, ilk.acan_kisi_id, r!.id]);
        sonuc = await sifirdanBaslat(db, { kalan: k.kalan, kismi: k.kismi, kullanicilar, yoneticiId }, SIFIRLAMA_SURE_MS);
        kisiler = await db.sorgu(
          `SELECT id = $1 AS yonetici, kullanici_adi IS NOT NULL AS girisli, pin_ozeti IS NOT NULL AS pinli, pin_belirlenecek AS belirlenecek
             FROM kisi ORDER BY id`, [yoneticiId]);
        throw new GeriAl();
      }), GeriAl);
      assert.ok(sonuc !== null && ((sonuc as { tablolar: Record<string, number> }).tablolar['stok_parti'] ?? 0) > 0, JSON.stringify(sonuc));
      assert.ok(kisiler.some((x) => x.yonetici && x.girisli));
      const oteki = kisiler.filter((x) => !x.yonetici);
      if (kullanicilar) assert.ok(oteki.some((x) => x.pinli && x.belirlenecek) && oteki.some((x) => x.pinli && !x.belirlenecek));
      else assert.ok(oteki.every((x) => !x.girisli && !x.pinli && !x.belirlenecek), JSON.stringify(oteki));
    });
  }

  for (const kullanicilar of [true, false]) {
    test(`4877: kurul imzası bekleyen hatalı parçayla: kullanıcılar ${kullanicilar ? 'kalsın' : 'kalmasın'} (işlem geri alınır)`, async () => {
      const k = sifirlamaKapsami({ kullanicilar, tanimlar: true });
      let sonuc: Awaited<ReturnType<typeof sifirdanBaslat>> | null = null;
      await assert.rejects(o().vt.tx(async (db) => {
        const hatali = await db.tek<{ id: number }>(
          `INSERT INTO uretim_emirleri_hatali_kaydi (uretim_emri_id, is_emri_id, hedef_emir_id, kalite_is_emri_id, hurda_nedeni_id, adet, kisi_id)
           SELECT i.uretim_emri_id, i.id, i.uretim_emri_id, i.id, (SELECT min(id) FROM hurda_nedeni), 1, $1 FROM uretim_emirleri_is_emri i ORDER BY i.id LIMIT 1 RETURNING id`, [yoneticiId]);
        const kurul = await db.tek<{ id: number }>(
          `INSERT INTO kalite_merkezi_kurul (hatali_kaydi_id, ciddiyet, karar, ncr_kimlik, kip, yazan_kisi_id) VALUES ($1, 'Majör', 'hurda', 'orn-ncr', 'uyar', $2) RETURNING id`,
          [hatali!.id, yoneticiId]);
        await db.sorgu("INSERT INTO kalite_merkezi_kurul_imzasi (kurul_id, birim, karar, kisi_id, yerine) VALUES ($1, 'kalite', 'onay', $2, false)", [kurul!.id, yoneticiId]);
        // Satırlar aynı işlemde yazıldı: ertelenmiş denetimleri canlıdaki gibi önceden kapanır.
        await db.sorgu('SET CONSTRAINTS ALL IMMEDIATE');
        await db.sorgu('SET CONSTRAINTS ALL DEFERRED');
        sonuc = await sifirdanBaslat(db, { kalan: k.kalan, kismi: k.kismi, kullanicilar, yoneticiId }, SIFIRLAMA_SURE_MS);
        throw new GeriAl();
      }), GeriAl);
      const { tablolar } = sonuc as unknown as { tablolar: Record<string, number> };
      assert.deepEqual(['uretim_emirleri_hatali_kaydi', 'kalite_merkezi_kurul', 'kalite_merkezi_kurul_imzasi'].map((t) => tablolar[t]), [1, 1, 1]);
    });
  }

  test('dal: kalan tablodaki boş olabilen bağ boşaltılır, satır kalır; silinen tablodaki bağlı satır silinir', async () => {
    await assert.rejects(o().sahip.tx(async (db) => {
      await db.sorgu('CREATE TABLE orn_ana (id int PRIMARY KEY)');
      await db.sorgu('CREATE TABLE orn_bos (id int PRIMARY KEY, ana_id int REFERENCES orn_ana)');
      await db.sorgu('CREATE TABLE orn_dolu (id int PRIMARY KEY, ana_id int NOT NULL REFERENCES orn_ana)');
      await db.sorgu('INSERT INTO orn_ana VALUES (1), (2)');
      await db.sorgu('INSERT INTO orn_bos VALUES (1, 1), (2, 2)');
      await db.sorgu('INSERT INTO orn_dolu VALUES (1, 1), (2, 2)');
      const ctid = "ARRAY(SELECT ctid FROM orn_ana WHERE id = 1)";
      const r = (await db.tek<{ r: Record<string, number> }>(`SELECT ayarlar_sifirlama_dal_sil('orn_ana', ${ctid}, '{}'::text[], 1) AS r`))!.r;
      assert.deepEqual(r, { orn_bos: 1, orn_dolu: 1 });
      assert.deepEqual(await db.sorgu('SELECT id, ana_id FROM orn_bos ORDER BY id'), [{ id: 1, ana_id: null }, { id: 2, ana_id: 2 }]);
      assert.deepEqual(await db.sorgu('SELECT id FROM orn_dolu ORDER BY id'), [{ id: 2 }]);
      // Silinen tablo listesindeyse boş olabilen bağ da boşaltılmaz, satır gider.
      const r2 = (await db.tek<{ r: Record<string, number> }>(
        "SELECT ayarlar_sifirlama_dal_sil('orn_ana', ARRAY(SELECT ctid FROM orn_ana WHERE id = 2), ARRAY['orn_bos'], 1) AS r"))!.r;
      assert.deepEqual(r2, { orn_bos: 1, orn_dolu: 1 });
      assert.equal((await db.tek<{ n: number }>('SELECT count(*)::int AS n FROM orn_bos'))!.n, 1);
      throw new GeriAl();
    }), GeriAl);
  });

  test('tetikleri yeniden açan her işlev önce ertelenmiş denetimleri koşturur (55006)', async () => {
    const islevler = await o().sahip.sorgu<{ ad: string; govde: string }>(
      `SELECT p.proname::text AS ad, p.prosrc AS govde FROM pg_proc p
        WHERE p.pronamespace = current_schema()::regnamespace AND p.prosrc ~ 'ENABLE (%s|ALWAYS )?TRIGGER'`);
    assert.ok(islevler.some((f) => f.ad === 'ayarlar_sifirdan_basla') && islevler.some((f) => f.ad === 'ayarlar_veri_temizle_kur'));
    await assert.rejects(o().vt.tx((db) => db.sorgu("SELECT ayarlar_sifirlama_dal_sil('rota', '{}'::tid[], '{}'::text[], 1)")), /permission denied/);
    for (const f of islevler) {
      const ac = f.govde.search(/EXECUTE t;/);
      const ani = f.govde.indexOf('SET CONSTRAINTS ALL IMMEDIATE');
      assert.ok(ani >= 0 && (ac < 0 || ani < ac), `${f.ad}: tetikler açılmadan SET CONSTRAINTS ALL IMMEDIATE`);
    }
  });

  test('kullanıcılar kalmasın: uçtan 200, yönetici, denetim izi ve göç kaydı kalır', async () => {
    const goc = await say('goc_kaydi');
    // saat-serbest: sunucu yedeğin yalnız şimdiye göre yaşını sınar; gün ve saat sonuca girmez
    const ad = yedekAdi(String(process.env['TMIV2_PG_DATABASE']), 'elle', new Date());
    await writeFile(path.join(dizin, ad), 'yedek');
    const ist = await app.inject({
      method: 'POST', url: '/api/veri-temizleme/sifirlama-istegi', headers: { cookie: yonetici, 'istek-kimligi': '00000000-0000-4000-8000-000000000002' },
    });
    assert.equal(ist.statusCode, 200, ist.body);
    const metin = Buffer.from((ist.json() as { metin: string }).metin);
    const izin = { istek: metin.toString('base64'), imza: sign(null, metin, anahtar.privateKey).toString('base64') };
    const c = await app.inject({
      method: 'POST', url: '/api/veri-temizleme/sifirla',
      payload: { kullanicilar: false, tanimlar: false, yedekAdi: ad, onay: 'SIFIRDAN BASLA', parola: PAROLA, izin },
      headers: { cookie: yonetici, 'istek-kimligi': '00000000-0000-4000-8000-000000000001' },
    });
    assert.equal(c.statusCode, 200, c.body);
    for (const t of ['rota_adimi', 'uretim_emri', 'uretim_emirleri_is_emri', 'stok_hareketi', 'stok_bakiye']) assert.equal(await say(t), 0, t);
    assert.equal(await say('goc_kaydi'), goc);
    assert.ok(await say('denetim_kaydi') > 0);
    assert.equal((await o().sahip.tek<{ n: number }>(
      "SELECT count(*)::int AS n FROM kisi WHERE id = $1 AND aktif AND kullanici_adi = 'sifirlayan'", [yoneticiId]))!.n, 1);
    assert.equal((await o().sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM pg_trigger WHERE NOT tgisinternal AND tgenabled = 'D'"))!.n, 0);
  });
});
