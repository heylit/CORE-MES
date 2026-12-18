import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { haritaOzetiCevabi, logoAmbarCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { HaritaOzetiCevabi, LogoAmbarCevabi } from '#paylasilan/sozlesme/stok.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { STOK_ISLEMLERI } from '#paylasilan/islemler/stok.ts';
import { logoEsliDepoMiktarlari } from './disari.ts';
import { deposuzBolumler } from './kurallar.ts';
import { acilisLogoAynaCozucusuKaydet, acilisLogoFarkiOku, bolumDeposuIsi } from './servis.ts';

// 4604 (S1 A): ekranda tek depo; gözü ya da stok alanı olan her bölümün depo kaydı eşlemede kendiliğinden açılır (elle depodan çıkarılmış
// bölüm de yeniden açılır). Geçiş işi güncellemeden sonra kimse haritayı kaydetmeden bunu bir kez yapar. Bölümün Logo ambarı Sistem
// Ayarları > Bağlantılar > Logo'da yazılır; stoklu bölümde değişim uyarıyla yazılır ve denetim kaydında kalır.
const PAROLA = 'dogru-parola-1';

describe('stok bölüm deposu ve Logo ambarı (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const iste = async <T = unknown>(kim: string | null, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<{ durum: number; govde: T }> => {
    const c = await app.inject({
      method: yontem, url: `/api${yol}`, headers: { ...(kim === null ? {} : { cookie: cerezler.get(kim) ?? '' }), ...(yontem === 'POST' ? { 'istek-kimligi': randomUUID() } : {}) }, ...(govde === undefined ? {} : { payload: govde as object }),
    });
    return { durum: c.statusCode, govde: c.json() as T };
  };
  const salon = async (kod: string): Promise<number> => (await o().vt.tek<{ id: number }>(
    'INSERT INTO atolye_salon (kod, ad, genislik, derinlik, hucre_boyu, kaydeden_kisi_id) VALUES ($1, $1, 20, 20, 4, (SELECT min(id) FROM kisi)) RETURNING id', [kod]))!.id;
  const raf = async (salonId: number, kod: string, bolme: number): Promise<void> => {
    const r = (await o().vt.tek<{ id: number }>(
      `INSERT INTO atolye_raf (salon_id, kod, ad, tur, bolme_sayisi, kat_sayisi, goz_sayisi, bolme_genisligi, derinlik, yukseklik, x, z, donus)
       VALUES ($1, $2, 'Deneme rafı', 'palet', $3, 1, 1, 2, 1, 2, 5, 5, 0) RETURNING id`, [salonId, kod, bolme]))!.id;
    for (let b = 1; b <= bolme; b++) await o().vt.sorgu('INSERT INTO atolye_goz (raf_id, bolme, kat, goz) VALUES ($1, $2, 1, 1)', [r, b]);
  };
  const alan = async (salonId: number, tur: string): Promise<void> => {
    await o().vt.sorgu('INSERT INTO atolye_alan (salon_id, tur, ad, x, z, donus, genislik, derinlik) VALUES ($1, $2, $3, 2, 2, 0, 2, 2)', [salonId, tur, `Deneme ${tur}`]);
  };
  const depoKodu = async (salonId: number): Promise<{ kod: string; aktif: boolean } | null> =>
    (await o().vt.tek<{ kod: string; aktif: boolean }>('SELECT kod, aktif FROM stok_depo WHERE atolye_salon_id = $1', [salonId])) ?? null;
  const konumSayisi = async (): Promise<number> => (await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_konum WHERE aktif'))!.n;

  before(async () => {
    ortam = await testVeritabaniKur('stok_bolum_deposu');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const yonetici = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    const yon = (await ortam.vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'"))!.id;
    for (const rol of ['depo', 'kalite']) {
      const r = (await ortam.vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rol]))!.id;
      await ortam.vt.tx(async (db) => {
        const k = await yoneticiOlustur(db, { ad: `Deneme ${rol}`, kullaniciAdi: rol, parola: PAROLA });
        await rolAta(db, yonetici, k, r);
        await rolAl(db, yonetici, k, yon);
      });
      const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: rol, parola: PAROLA } });
      assert.equal(g.statusCode, 200);
      cerezler.set(rol, String(g.headers['set-cookie']).split(';')[0] ?? '');
    }
    // Bütün stok işlemleri olup yalnız stok.harita-yaz'ı olmayan kişi (Logo ambarı yazma yetkisinin sınırı).
    const ozel = (await ortam.sahip.tek<{ id: number }>("INSERT INTO rol (kod, ad) VALUES ('orn_stokcu', 'ORN stokçu') RETURNING id"))!.id;
    for (const i of STOK_ISLEMLERI.filter((x) => x !== 'stok.harita-yaz')) await ortam.sahip.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [ozel, i]);
    await ortam.vt.tx(async (db) => {
      const k = await yoneticiOlustur(db, { ad: 'Deneme stokçu', kullaniciAdi: 'stokcu', parola: PAROLA });
      await rolAta(db, yonetici, k, ozel);
      await rolAl(db, yonetici, k, yon);
    });
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'stokcu', parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerezler.set('stokcu', String(g.headers['set-cookie']).split(';')[0] ?? '');
  });
  after(async () => { await ortam?.kaldir(); });

  test('kural: deposuz bölüm ve konum olamayan yer; fabrika geneli alan sayılmaz, aktif depolu bölüm listede yok, pasif depo kimliğiyle döner', () => {
    const goz = (id: number, salonId: number) => ({ id, adres: `R-${id}`, salonId, salonKodu: `S${salonId}`, bolme: 1, kat: 1, rafAktif: true });
    const sonuc = deposuzBolumler({
      gozler: [goz(1, 10), goz(2, 10), goz(3, 20), goz(4, 30)],
      alanlar: [{ id: 1, salonId: 10, tur: 'kabul', ad: 'k' }, { id: 2, salonId: 40, tur: 'fason', ad: 'f' }, { id: 3, salonId: 40, tur: 'yuruyus_yolu', ad: 'y' }],
      depolar: [{ id: 1, kod: 'ANA', salonId: null, aktif: true }, { id: 2, kod: 'S20', salonId: 20, aktif: true }, { id: 3, kod: 'S30', salonId: 30, aktif: false }],
    });
    assert.deepEqual(sonuc, [
      { salonId: 10, kod: 'S10', depoId: null, yer: 3 },
      { salonId: 30, kod: 'S30', depoId: 3, yer: 1 },
      { salonId: 40, kod: 'BOLUM40', depoId: null, yer: 0 },
    ]);
  });

  const depoSayisi = async (): Promise<number> => (await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_depo'))!.n;
  const surumler = async (): Promise<string> => JSON.stringify(await o().vt.sorgu('SELECT id, surum, aktif FROM stok_depo ORDER BY id'));
  const konumDeposu = async (salonId: number, tur: string): Promise<string | undefined> => (await o().vt.tek<{ depo: string }>(
    'SELECT d.kod AS depo FROM stok_konum k JOIN stok_depo d ON d.id = k.depo_id JOIN atolye_alan a ON a.id = k.atolye_alan_id WHERE a.salon_id = $1 AND a.tur = $2', [salonId, tur]))?.depo;
  const isKos = (): Promise<void> => o().vt.tx((db) => bolumDeposuIsi(db));
  const kart = async (n: number): Promise<number> => {
    await o().sahip.sorgu('INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ($1, 0) ON CONFLICT (onek) DO NOTHING', ['BD-DNM-']);
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       SELECT 'bd-dnm-' || $1::int, 'sarf', 'BD-DNM-', $1::int, 'aktif', jsonb_build_object('id', 'bd-dnm-' || $1::int, 'com', jsonb_build_object('ad', 'Deneme sarf')), id, id
         FROM kisi ORDER BY id LIMIT 1 RETURNING no`, [n]))!.no;
  };

  test('eski "Depo yap" ve "Bütün bölümleri depo yap" uçları yok', async () => {
    assert.equal((await iste('depo', 'POST', '/stok/harita-bolumleri/toplu-depo')).durum, 404);
    assert.equal((await iste('depo', 'POST', '/stok/harita-bolumleri/1/depo', { depo: true })).durum, 404);
  });

  test('geçiş işi: deposuz ve pasif depolu bölümler depo olur, gözleri ve alanları konum olur; ikinci tur hiçbir şey yazmaz', async () => {
    const a = await salon('TD-A');
    await raf(a, 'TA', 2);
    await alan(a, 'kabul');
    await alan(a, 'yuruyus_yolu');
    const b = await salon('TD-B');
    await alan(b, 'depo_zemini');
    await alan(b, 'fason');
    // Elle depodan çıkarılmış bölüm (eski "Depodan çıkar"): 4604'te raf haritadaysa konumdur, depo yeniden açılır.
    const c = await salon('TD-C');
    await raf(c, 'TC', 1);
    await o().sahip.sorgu("INSERT INTO stok_depo (kod, ad, atolye_salon_id, aktif) VALUES ('TDC', 'TD-C', $1, false)", [c]);
    // 4604 öncesi eşleme fason alanını deposuz bölümde ANA'da konum yapmıştı; iş onu bölümün deposuna taşır (stoksuz; yeni konum sayılmaz).
    await o().sahip.sorgu(`INSERT INTO stok_konum (depo_id, kod, tur, ad, atolye_alan_id) SELECT (SELECT id FROM stok_depo WHERE kod = 'ANA'), 'ALAN-' || a.id, 'fason', a.ad, a.id
      FROM atolye_alan a WHERE a.salon_id = $1 AND a.tur = 'fason'`, [b]);
    assert.equal(await konumDeposu(b, 'fason'), 'ANA');

    const oz = await iste<HaritaOzetiCevabi>('depo', 'GET', '/stok/harita-ozeti');
    haritaOzetiCevabi.parse(oz.govde);
    assert.equal(oz.govde.deposuzYer, 2 + 1 + 1 + 1, 'A: iki göz ve kabul; B: depo zemini; C: pasif depodaki göz');
    const once = await konumSayisi();

    await isKos();
    assert.deepEqual(await depoKodu(a), { kod: 'TDA', aktif: true });
    // Yalnız alanı olan bölümün kodu harita alanında yoktur: BOLUM<no>.
    assert.deepEqual(await depoKodu(b), { kod: `BOLUM${b}`, aktif: true });
    assert.deepEqual(await depoKodu(c), { kod: 'TDC', aktif: true });
    // 4604 D4: A'nın kabul alanına yeni konum açılmaz, sabit KABUL ona bağlanır.
    assert.equal(await konumSayisi(), once + 4, 'A: iki göz; B: depo zemini; C: göz');
    assert.deepEqual(await o().vt.tek("SELECT a.salon_id AS \"salonId\", d.kod AS depo FROM stok_konum k JOIN atolye_alan a ON a.id = k.atolye_alan_id JOIN stok_depo d ON d.id = k.depo_id WHERE k.kod = 'KABUL'"), { salonId: a, depo: 'TDA' });
    assert.equal(await konumDeposu(b, 'fason'), `BOLUM${b}`);
    assert.equal(await konumDeposu(a, 'yuruyus_yolu'), undefined, 'yürüyüş yolu konum olmaz');
    assert.equal((await iste<HaritaOzetiCevabi>('depo', 'GET', '/stok/harita-ozeti')).govde.deposuzYer, 0);

    const depo = await depoSayisi(), surum = await surumler(), konum = await konumSayisi();
    await isKos();
    assert.deepEqual([await depoSayisi(), await surumler(), await konumSayisi()], [depo, surum, konum]);
  });

  test('ANA\'daki stoklu alan konumu bölüm deposu açılınca uyarı vermez, yerinde kalır; boşalınca bölüm deposuna geçer', async () => {
    const e = await salon('TD-E');
    await alan(e, 'karantina');
    const k = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO stok_konum (depo_id, kod, tur, ad, atolye_alan_id) SELECT (SELECT id FROM stok_depo WHERE kod = 'ANA'), 'ALAN-' || a.id, 'karantina', a.ad, a.id
         FROM atolye_alan a WHERE a.salon_id = $1 RETURNING id`, [e]))!.id;
    const m = await kart(1);
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, miktar, ilk_giris, kalite_durumu) VALUES ($1, $2, 3, now(), 'karar_bekliyor')", [m, k]);
    const esle = await iste<{ atlanan: string[] }>('depo', 'POST', '/stok/konumlar/haritadan-esle');
    assert.equal(esle.durum, 200, JSON.stringify(esle.govde));
    assert.deepEqual(esle.govde.atlanan, []);
    assert.deepEqual(await depoKodu(e), { kod: `BOLUM${e}`, aktif: true });
    assert.equal(await konumDeposu(e, 'karantina'), 'ANA');
    await o().sahip.sorgu('DELETE FROM stok_bakiye WHERE konum_id = $1', [k]);
    assert.equal((await iste('depo', 'POST', '/stok/konumlar/haritadan-esle')).durum, 200);
    assert.equal(await konumDeposu(e, 'karantina'), `BOLUM${e}`);
  });

  test('bir bölümde hata olursa iş hiçbir depo ve konum yazmaz; sonraki tur tamamlar', async () => {
    const f = await salon('TD-F');
    await raf(f, 'TF', 2);
    const g = await salon('TD-G');
    await raf(g, 'TG', 1);
    const once = await konumSayisi(), onceDepo = await depoSayisi();
    await o().sahip.sorgu(`CREATE FUNCTION deneme_depo_reddi() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.kod = 'TDG' THEN RAISE EXCEPTION 'deneme reddi'; END IF; RETURN NEW; END $$`);
    await o().sahip.sorgu('CREATE TRIGGER deneme_depo_reddi BEFORE INSERT ON stok_depo FOR EACH ROW EXECUTE FUNCTION deneme_depo_reddi()');
    try {
      await assert.rejects(isKos());
    } finally {
      await o().sahip.sorgu('DROP TRIGGER deneme_depo_reddi ON stok_depo');
      await o().sahip.sorgu('DROP FUNCTION deneme_depo_reddi()');
    }
    assert.equal(await depoSayisi(), onceDepo, 'ilk bölümün deposu da geri alındı');
    assert.equal(await konumSayisi(), once);
    await isKos();
    assert.equal(await depoSayisi(), onceDepo + 2);
    assert.equal(await konumSayisi(), once + 3);
  });

  test('aynı anda iki eşleme aynı bölüme iki depo açmaya kalkmaz: işlem kilidi ikinciyi bekletir, ikisi de geçer', async () => {
    const h = await salon('TD-H');
    await raf(h, 'TH', 3);
    const onceDepo = await depoSayisi();
    const sonuc = await Promise.allSettled(Array.from({ length: 6 }, () => isKos()));
    assert.deepEqual(sonuc.filter((x) => x.status === 'rejected').map((x) => String(x.reason)), []);
    assert.equal(await depoSayisi(), onceDepo + 1);
    assert.deepEqual(await depoKodu(h), { kod: 'TDH', aktif: true });
  });

  test('Logo ambarı: yazılır, boşaltılır; başka bölümün ambarı 409; yetkisiz 403, girişsiz 401', async () => {
    const d = (await o().vt.tek<{ id: number }>("SELECT id FROM stok_depo WHERE kod = 'TDA'"))!.id;
    const d2 = (await o().vt.tek<{ id: number }>("SELECT id FROM stok_depo WHERE kod = 'TDC'"))!.id;
    assert.equal((await iste(null, 'POST', `/stok/depolar/${d}/logo-ambar`, { ambarNo: 7 })).durum, 401);
    assert.equal((await iste('kalite', 'POST', `/stok/depolar/${d}/logo-ambar`, { ambarNo: 7 })).durum, 403);
    assert.equal((await iste('stokcu', 'POST', `/stok/depolar/${d}/logo-ambar`, { ambarNo: 7 })).durum, 403, 'stok.harita-yaz olmadan yazılmaz');
    assert.equal((await o().vt.tek<{ no: number | null }>('SELECT logo_ambar_no AS no FROM stok_depo WHERE id = $1', [d]))!.no, null);
    const y = await iste<LogoAmbarCevabi>('depo', 'POST', `/stok/depolar/${d}/logo-ambar`, { ambarNo: 7 });
    assert.equal(y.durum, 200, JSON.stringify(y.govde));
    logoAmbarCevabi.parse(y.govde);
    assert.equal(y.govde.uyari, null, 'stoksuz bölümde uyarı yok');
    assert.equal(y.govde.depolar.find((x) => x.id === d)?.logoAmbarNo, 7);
    const c = await iste<{ mesaj?: string; hata?: string }>('depo', 'POST', `/stok/depolar/${d2}/logo-ambar`, { ambarNo: 7 });
    assert.equal(c.durum, 409);
    assert.match(JSON.stringify(c.govde), /başka bir bölüme atanmış/);
    assert.equal((await iste('depo', 'POST', `/stok/depolar/${d}/logo-ambar`, { ambarNo: -1 })).durum, 400);
    assert.equal((await iste('depo', 'POST', '/stok/depolar/999999/logo-ambar', { ambarNo: 8 })).durum, 404);
    // Pasif depoya ambar yazılmaz.
    await o().sahip.sorgu('UPDATE stok_depo SET aktif = false WHERE id = $1', [d2]);
    assert.equal((await iste('depo', 'POST', `/stok/depolar/${d2}/logo-ambar`, { ambarNo: 8 })).durum, 404);
    assert.equal((await o().vt.tek<{ no: number | null }>('SELECT logo_ambar_no AS no FROM stok_depo WHERE id = $1', [d2]))!.no, null);
    await o().sahip.sorgu('UPDATE stok_depo SET aktif = true WHERE id = $1', [d2]);
    const bos = await iste<LogoAmbarCevabi>('depo', 'POST', `/stok/depolar/${d}/logo-ambar`, { ambarNo: null });
    assert.equal(bos.govde.depolar.find((x) => x.id === d)?.logoAmbarNo, null);
  });

  test('Logo ambarı: stoklu bölümde değişim uyarıyla yazılır, eski ve yeni ambar denetimde; ANA değişince ambarsız bölümlerin stoğu da sayılır', async () => {
    const d = (await o().vt.tek<{ id: number }>("SELECT id FROM stok_depo WHERE kod = 'TDA'"))!.id;
    const konum = (await o().vt.tek<{ id: number }>('SELECT id FROM stok_konum WHERE depo_id = $1 AND aktif ORDER BY id LIMIT 1', [d]))!.id;
    const m = await kart(2);
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, miktar, ilk_giris) VALUES ($1, $2, 2, now())", [m, konum]);
    const y = await iste<LogoAmbarCevabi>('depo', 'POST', `/stok/depolar/${d}/logo-ambar`, { ambarNo: 9 });
    assert.equal(y.durum, 200, JSON.stringify(y.govde));
    assert.match(y.govde.uyari ?? '', /TDA bölümünde 1 stok satırı var; Logo'da eski ambardan yeni ambara transfer fişini elle yapın/);
    const iz = await o().vt.tek<{ ek: unknown }>("SELECT govde->'_ek' AS ek FROM denetim_kaydi WHERE yol = '/stok/depolar/:id/logo-ambar' ORDER BY id DESC LIMIT 1");
    assert.deepEqual(iz?.ek, [{ depo: 'TDA', eskiAmbar: null, yeniAmbar: 9, bakiyeSatiri: 1, ambarFisi: 0 }]);
    // Aynı değer yeniden yazılınca uyarı ve iz satırı yok.
    assert.equal((await iste<LogoAmbarCevabi>('depo', 'POST', `/stok/depolar/${d}/logo-ambar`, { ambarNo: 9 })).govde.uyari, null);
    // TDA'nın ambarı boşaltılınca ANA'nın ambarını kullanır; ANA değişirse TDA'nın stoğu da Logo'da yer değiştirir.
    await iste('depo', 'POST', `/stok/depolar/${d}/logo-ambar`, { ambarNo: null });
    const ana = (await o().vt.tek<{ id: number }>("SELECT id FROM stok_depo WHERE kod = 'ANA'"))!.id;
    const u = await iste<LogoAmbarCevabi>('depo', 'POST', `/stok/depolar/${ana}/logo-ambar`, { ambarNo: 1 });
    assert.match(u.govde.uyari ?? '', /^ANA ve ambarı atanmamış bölümlerde \d+ stok satırı var/);
  });

  test('etkin ambar: ambarsız bölümün stoğu malzeme kartının Logo karşılaştırmasında ve açılış Logo farkında ANA ambarıyla, ambarlı bölümünki kendi ambarıyla okunur', async () => {
    const depo = async (kod: string) => (await o().vt.tek<{ id: number }>('SELECT id FROM stok_depo WHERE kod = $1', [kod]))!.id;
    const ana = await depo('ANA'), tda = await depo('TDA'), tdc = await depo('TDC');
    await o().sahip.sorgu('UPDATE stok_depo SET logo_ambar_no = CASE id WHEN $1 THEN 1 WHEN $3 THEN 5 END WHERE id IN ($1, $2, $3)', [ana, tda, tdc]);
    const m = await kart(3);
    for (const d of [tda, tdc]) {
      const k = (await o().vt.tek<{ id: number }>('SELECT id FROM stok_konum WHERE depo_id = $1 AND aktif ORDER BY id LIMIT 1', [d]))!.id;
      await o().sahip.sorgu('INSERT INTO stok_bakiye (malzeme_id, konum_id, miktar, ilk_giris) VALUES ($1, $2, 4, now())', [m, k]);
    }
    const satirlar = await o().vt.tx((db) => logoEsliDepoMiktarlari(db, m));
    const satir = (kod: string) => satirlar.find((x) => x.depoKod === kod);
    assert.equal(satir('TDA')?.logoAmbarNo, 1, 'ambarsız bölüm ANA ambarında sayılır');
    assert.equal(Number(satir('TDA')?.miktar), 4);
    assert.equal(satir('TDC')?.logoAmbarNo, 5);
    // Aynı ambarda ambarı kendinde tanımlı depo (ANA) önce gelir; ambarsız bölüm onun arkasındadır.
    const sira = satirlar.map((x) => x.depoKod);
    assert.ok(sira.indexOf('ANA') < sira.indexOf('TDA'), sira.join(','));
    const okunan: number[] = [];
    acilisLogoAynaCozucusuKaydet(async (_db, ambarNo) => { okunan.push(ambarNo); return { acik: true, sonOkuma: null, satirlar: [] }; });
    for (const [d, beklenen] of [[tda, 1], [tdc, 5]] as const) {
      const sayim = (await o().sahip.tek<{ id: number }>('INSERT INTO stok_acilis_sayimi (depo_id, acan_id) VALUES ($1, (SELECT min(id) FROM kisi)) RETURNING id', [d]))!.id;
      const f = await o().vt.tx((db) => acilisLogoFarkiOku(db, sayim));
      assert.equal(f.ambarNo, beklenen);
      assert.equal(f.durum, 'hazir');
    }
    assert.deepEqual(okunan, [1, 5]);
  });
});
