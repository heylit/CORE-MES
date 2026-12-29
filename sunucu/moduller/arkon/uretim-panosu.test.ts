import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { AnomaliOlaylariCevabi, BelgelerCevabi } from '#paylasilan/sozlesme/arkon.ts';
import type { GunlukHedefCevabi } from '#paylasilan/sozlesme/gunluk-hedef.ts';
import type { OeeCevabi } from '#paylasilan/sozlesme/oee.ts';
import { uretimPanosuCevabi, type UretimPanosuCevabi } from '#paylasilan/sozlesme/uretim-panosu.ts';
import { tesisGunBasi } from '#paylasilan/tesis-zamani.ts';
import { uygulamaSecenekleri } from '../../uygulama-secenekleri.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { emirBaslat, emirDurdur, emirSayim, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import * as sorgular from './sorgular.ts';
import { uretimPanosu } from './uretim-panosu.ts';

const PAROLA = 'dogru-parola-1';
const BOLUMLER = ['makine', 'hedef', 'sapma', 'hazirlik', 'bakim'] as const;
interface Yer { istasyonId: number; konumId: number; kod: string; makineId: number; makineKodu: string }
interface Emir { id: number; isEmriId: number }

// 4714: Üretim'in tek panosu. Sayılar bugünkü uçlarla aynıdır; yetkisi olmayan bölüm null gelir ve hiçbir sayıya iz bırakmaz.
describe('üretim panosu (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici: Kullanici;
  let cerez = '';
  let [projeId, tipId, merkez, digerMerkez, plansizNeden, planliNeden] = [0, 0, 0, 0, 0, 0];
  let sira = 0;
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const ekle = async (sql: string, deger: unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, deger))!.id;
  const tx = <T>(f: (db: Db) => Promise<T>): Promise<T> => o().vt.tx(f);

  async function giris(kullaniciAdi: string): Promise<string> {
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(g.statusCode, 200, g.body);
    return String(g.headers['set-cookie']).split(';')[0]!;
  }
  async function kisiKur(kullaniciAdi: string, islemler: readonly string[]): Promise<{ kisi: Kullanici; cerez: string }> {
    const yoneticiRolu = await ekle("SELECT id FROM rol WHERE kod = 'yonetici'");
    const rol = await ekle('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`gecici_${kullaniciAdi}`]);
    await o().sahip.sorgu('INSERT INTO rol_islemi (rol_id, islem) SELECT $1, unnest($2::text[])', [rol, islemler]);
    const kisi = await tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `ORN ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yonetici.id, id, rol);
      await rolAl(db, yonetici.id, id, yoneticiRolu);
      return (await kullaniciYukle(db, id))!;
    });
    return { kisi, cerez: await giris(kullaniciAdi) };
  }
  async function yerKur(isMerkeziId = merkez): Promise<Yer> {
    const kod = `UPN${String((sira += 1))}`;
    const istasyonId = await ekle("INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif, tip) VALUES ($1, $2, $3, true, 'talasli') RETURNING id", [kod, `ORN ${kod}`, isMerkeziId]);
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) VALUES ($1, $2)', [yonetici.id, istasyonId]);
    const konumId = await ekle(`INSERT INTO stok_konum (depo_id, kod, tur, ad, istasyon_id) SELECT id, 'IST-' || $1::int, 'istasyon', 'ORN istasyon', $1::int FROM stok_depo WHERE kod = 'ANA' RETURNING id`, [istasyonId]);
    return { istasyonId, konumId, kod, makineKodu: `${kod}-M`, makineId: await ekle('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`${kod}-M`, 'ORN tezgah', istasyonId]) };
  }
  async function kart(tur: 'hammadde' | 'mamul'): Promise<number> {
    const kimlik = `upn-${String((sira += 1))}`;
    return ekle(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'UPN-', $3, 'aktif', $4, $5, $5) RETURNING no AS id`,
      [kimlik, tur, sira, JSON.stringify({ id: kimlik, com: { ad: `ORN ${kimlik}`, birim: 'adet' } }), yonetici.id]);
  }
  // OP 10 adet başına bir hammadde ister; rota yürürlüktedir (ilk parça ve malzeme okuması gerçek rotadan geçsin).
  async function emirAc(yer: Yer, adet = 10, kaynak: { tur: 'makine' | 'kisi'; id: number } = { tur: 'makine', id: yer.makineId }): Promise<Emir> {
    const [urun, hammadde] = [await kart('mamul'), await kart('hammadde')];
    const revizyon = await ekle("INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, acan_kisi_id) VALUES ($1, 'mamul', 'A', $2) RETURNING id", [urun, yonetici.id]);
    await o().sahip.sorgu('INSERT INTO rota_op_numarasi (malzeme_id, op_no, ilk_revizyon_id) VALUES ($1, 10, $2)', [urun, revizyon]);
    const adim = await ekle('INSERT INTO rota_adimi (revizyon_id, malzeme_id, op_no, sira, operasyon_tipi_id, ad) VALUES ($1, $2, 10, 1, $3, $4) RETURNING id', [revizyon, urun, tipId, 'Freze']);
    await o().sahip.sorgu('INSERT INTO rota_bileseni (adim_id, malzeme_id, miktar) VALUES ($1, $2, 1)', [adim, hammadde]);
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, miktar, ilk_giris) VALUES ($1, $2, '100', now())", [hammadde, yer.konumId]);
    await o().sahip.sorgu("UPDATE rota_revizyonu SET durum = 'onay_bekliyor', gonderen_kisi_id = $2, gonderme = now() WHERE id = $1", [revizyon, yonetici.id]);
    await o().sahip.sorgu("UPDATE rota_revizyonu SET durum = 'onayli', onaylayan_kisi_id = $2, onaylama = now(), dort_gozsuz_onay = true WHERE id = $1", [revizyon, yonetici.id]);
    await o().sahip.sorgu("UPDATE rota_revizyonu SET durum = 'yururlukte', yururluge_alan_kisi_id = $2, yururluge_alma = now() WHERE id = $1", [revizyon, yonetici.id]);
    const c = await tx((db) => uretimEmriAc(db, yonetici, {
      malzemeNo: urun, adet, teslim: null, kaynakRotaRevizyonId: revizyon, projeId,
      isEmirleri: [{
        sira: 1, opNo: 10, ad: 'Freze', operasyonTipiId: tipId, kaynak, ayarSuresiDk: '10', birimSureDk: '1', terminGun: null,
        bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler: [{ malzemeNo: hammadde, miktar: '1' }],
      }],
    }));
    return { id: c.uretimEmriId, isEmriId: c.isEmriIdleri[0]! };
  }
  const baslat = (e: Emir, y: Yer) => tx((db) => emirBaslat(db, yonetici, e.id, [y.makineId], undefined, e.isEmriId));
  const cagir = (k: string | null, yol: string) => app.inject({ method: 'GET', url: `/api${yol}`, headers: k === null ? {} : { cookie: k } });
  async function oku<T>(yol: string, k = cerez): Promise<T> {
    const c = await cagir(k, yol);
    assert.equal(c.statusCode, 200, c.body);
    return c.json<T>();
  }
  const pano = async (k = cerez): Promise<UretimPanosuCevabi> => uretimPanosuCevabi.parse(await oku('/arkon/uretim-panosu', k));
  const durumu = (p: UretimPanosuCevabi, y: Yer) => p.makine!.durumlar.find((d) => d.makineId === y.makineId)!;
  const satiri = (p: UretimPanosuCevabi, y: Yer) => p.makineler.find((m) => m.id === y.makineId)!;
  const olayAc = (e: Emir, y: Yer, dakika: number) => tx((db) => sorgular.anomaliOlayiAc(db, {
    tur: 'sure-asimi', isEmriId: e.isEmriId, uretimEmriId: e.id, emirNo: 'ORN', opNo: 10, istasyonId: y.istasyonId, kaynakTur: 'makine', kaynakId: y.makineId, kayitId: null, planSurumu: null,
    planAni: null, tabanAni: null, tabanDakika: null, gercekAni: null, dakika, kokOlayId: null, acilis: new Date().toISOString(), kapanis: null, // saat-serbest: açık olayın anı sonucu etkilemez
  }));
  const belgeYaz = (kimlik: string, govde: object) => tx((db) => sorgular.belgeYaz(db, 'maint', kimlik, { id: kimlik, ...govde }, 1, yonetici.id));
  const cagriAc = async (y: { kod: string }, ek: object = {}) => {
    const cid = randomUUID();
    const c = await app.inject({
      method: 'POST', url: '/api/arkon/kayitlar/calls/ekle', headers: { cookie: cerez, 'istek-kimligi': randomUUID() },
      payload: { satirlar: [{ cid, at: Date.now(), callId: cid, team: 'kalite', phase: 'open', machine: y.kod, note: 'ORN not', ...ek }], kaynak: 'upn' },
    });
    assert.equal(c.statusCode, 200, c.body);
    return cid;
  };

  before(async () => {
    ortam = await testVeritabaniKur('arkon_uretim_panosu');
    const { vt, ayar, sahip } = ortam;
    yonetici = (await vt.tx(async (db) => kullaniciYukle(db, await yoneticiOlustur(db, { ad: 'ORN yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }))))!;
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('UPN-', 0)");
    projeId = await ekle("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORN.UPN', 'ORN proje', $1) RETURNING id", [yonetici.id]);
    tipId = await ekle("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('UPN', 'ORN tip', 'TAL') RETURNING id");
    merkez = await ekle("INSERT INTO is_merkezi (kod, ad) VALUES ('UPNM', 'ORN merkez') RETURNING id");
    digerMerkez = await ekle("INSERT INTO is_merkezi (kod, ad) VALUES ('UPND', 'ORN diğer') RETURNING id");
    plansizNeden = await ekle("INSERT INTO durus_nedeni (kod, ad, kategori, sira) VALUES ('UPN-D', 'ORN takım bekliyor', 'plansiz', 901) RETURNING id");
    planliNeden = await ekle("INSERT INTO durus_nedeni (kod, ad, kategori, sira) VALUES ('UPN-P', 'ORN mola', 'planli', 902) RETURNING id");
    app = await uygulamaKur(uygulamaSecenekleri(vt, ayar));
    cerez = await giris('yonetici');
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('oturumsuz 401; Pano işlemi olmayan (operatör, yalnız kuyruk) 403', async () => {
    assert.equal((await cagir(null, '/arkon/uretim-panosu')).statusCode, 401);
    const { cerez: k } = await kisiKur('operator', ['arkon.operator', 'sayfa.kuyruk', 'sayfa.arkon', 'sayfa.uretim-terminali', 'terminal.uret']);
    assert.equal((await cagir(k, '/arkon/uretim-panosu')).statusCode, 403);
  });

  test('altı rol: yalnız bugünkü ekranlarının bölümü dolu; kapalı bölüm özete ve dikkate iz bırakmaz', async () => {
    const y = await yerKur();
    const e = await emirAc(y);
    await olayAc(e, y, 25);
    await belgeYaz('upn-rol-plan', { type: 'plan', mc: y.makineKodu, title: 'ORN yağlama', everyDays: 1 });
    const beklenen: Readonly<Record<string, readonly (typeof BOLUMLER)[number][]>> = {
      'arkon.planlama': ['bakim'], 'arkon.hazirlik': ['bakim'], 'arkon.kalite': ['sapma', 'hazirlik', 'bakim'], 'arkon.amir': ['hazirlik'], 'arkon.bakim': ['sapma', 'hazirlik'], 'arkon.yonetici': [],
    };
    const dikkat = new Map<string, [string | null, string | null]>();
    for (const [islem, kapali] of Object.entries(beklenen)) {
      const p = await pano((await kisiKur(islem.replace('arkon.', 'rol_'), [islem, 'sayfa.arkon'])).cerez);
      assert.deepEqual(BOLUMLER.filter((b) => p[b] === null), kapali, islem);
      assert.deepEqual(BOLUMLER.filter((b) => p.ozet[b] === null), kapali, `${islem} özet`);
      dikkat.set(islem, [satiri(p, y).dikkat, p.isler.find((i) => i.isEmriId === e.isEmriId)!.dikkat]);
    }
    assert.deepEqual(dikkat.get('arkon.yonetici'), ['sapma', 'sapma']);
    assert.deepEqual(dikkat.get('arkon.bakim'), ['bakim', null]);
    assert.deepEqual(dikkat.get('arkon.kalite'), [null, null], 'göremediği sapma ve bakımın izi yok');
  });

  test('4965: müdür rolleri hazırlık bölümünü okur, Hazırlık yolundan değiştiremez; vardiya sorumlusuna kapalı kalır', async () => {
    const y = await yerKur();
    const e = await emirAc(y);
    const yoneticininki = await pano();
    const kapsamsiz = yoneticininki.hazirlik!.isler.find((i) => i.isEmriId === e.isEmriId)!;
    const yaz = (k: string, yol: string, payload: object) => app.inject({ method: 'POST', url: `/api/arkon/${yol}`, headers: { cookie: k, 'istek-kimligi': randomUUID() }, payload });
    const paket = { id: `tmi-ie-${String(e.isEmriId)}`, no: 'ORN', status: 'published' };
    const sayi = async () => (await o().sahip.tek<{ n: number }>("SELECT (SELECT count(*) FROM arkon_belge WHERE depo = 'pkgs')::int + (SELECT count(*) FROM arkon_hazirlik_maddesi)::int AS n"))!.n;
    const once = await sayi();
    // Yerleşik rolün gerçek işlem listesi: rol dağılımı değişirse test de değişir.
    for (const rol of ['mudur', 'uretim_muduru', 'genel_mudur', 'genel_mudur_yardimcisi', 'vardiya_sorumlusu']) {
      const { l } = (await o().sahip.tek<{ l: string[] }>('SELECT array_agg(i.islem) AS l FROM rol r JOIN rol_islemi i ON i.rol_id = r.id WHERE r.kod = $1', [rol]))!;
      const { cerez: k } = await kisiKur(`hz_${rol}`, l);
      const p = await pano(k);
      if (rol === 'vardiya_sorumlusu') assert.deepEqual([p.hazirlik, p.ozet.hazirlik], [null, null]);
      else assert.deepEqual([p.hazirlik!.isler.find((i) => i.isEmriId === e.isEmriId), p.ozet.hazirlik], [kapsamsiz, yoneticininki.ozet.hazirlik], rol);
      const cevaplar = [
        await yaz(k, 'hazirlik-maddeleri', { isEmriId: e.isEmriId, ad: 'ORN madde' }), await yaz(k, 'hazirlik-maddeleri/1/isaretle', { olay: 'tamamla' }),
        await yaz(k, `belgeler/pkgs/${paket.id}/yaz`, { govde: paket, taban: null, kaynak: 'upn' }), await yaz(k, `belgeler/pkgs/${paket.id}/sil`, { kaynak: 'upn' }),
      ];
      assert.deepEqual(cevaplar.map((c) => c.statusCode), [403, 403, 403, 403], `${rol}: ${cevaplar.map((c) => c.body).join(' ')}`);
    }
    assert.equal(await sayi(), once);
  });

  test('makine durumu, sırası ve çağrısı işin gerçek hâlini izler', async () => {
    const [a, b, c] = [await yerKur(), await yerKur(), await yerKur()];
    const [sonraki, calisan, duran, molada] = [await emirAc(a), await emirAc(a), await emirAc(b), await emirAc(c)];
    await baslat(calisan, a);
    await tx((db) => emirSayim(db, yonetici, calisan.id, { tur: 'saglam', adet: 3 }, { isEmriId: calisan.isEmriId, ilkParca: 'gerekmez' }));
    await baslat(duran, b);
    await tx((db) => emirDurdur(db, yonetici, duran.id, plansizNeden, undefined, duran.isEmriId));
    await baslat(molada, c);
    await tx((db) => emirDurdur(db, yonetici, molada.id, planliNeden, undefined, molada.isEmriId));
    const cagri = await cagriAc(b);
    const p = await pano();
    assert.deepEqual([durumu(p, a), durumu(p, b), durumu(p, c)].map((d) => [d.durum, d.isEmriId, d.neden]), [
      ['calisiyor', calisan.isEmriId, null], ['durdu', duran.isEmriId, 'ORN takım bekliyor'], ['planli-durus', molada.isEmriId, 'ORN mola'],
    ]);
    assert.ok(durumu(p, a).beri !== null && durumu(p, b).beri !== null);
    assert.deepEqual(satiri(p, a).isler, [calisan.isEmriId, sonraki.isEmriId], 'çalışan iş önce');
    const is = p.isler.find((i) => i.isEmriId === calisan.isEmriId)!;
    assert.deepEqual([is.durum, is.adet, is.biten, is.makineler], ['calisiyor', 10, 3, [a.makineId]]);
    assert.deepEqual(p.makine!.cagrilar.filter((x) => x.id === cagri).map((x) => [x.ekip, x.istasyonId, x.makineId, x.not]), [['kalite', b.istasyonId, b.makineId, 'ORN not']]);
    assert.equal(satiri(p, b).dikkat, 'cagri');
    const say = (d: string): number => p.makine!.durumlar.filter((x) => x.durum === d).length;
    assert.deepEqual([p.ozet.makine!.calisiyor, p.ozet.makine!.plansizDurus, p.ozet.makine!.planliDurus], [say('calisiyor'), say('durdu'), say('planli-durus')]);
  });

  test('bugün hatalı: makinede girilen hurda ve ret toplanır; dünkü sayılmaz, girilmeyen makinede sıfırdır', async () => {
    const [y, bos] = [await yerKur(), await yerKur()];
    const e = await emirAc(y);
    await baslat(e, y);
    const hurdaNedeniId = await ekle("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('UPN-H', 'ORN çizik', 903) RETURNING id");
    const say = (tur: 'hurda' | 'saglam', adet: number) => tx((db) => emirSayim(db, yonetici, e.id, { tur, adet, ...(tur === 'saglam' ? {} : { hurdaNedeniId }) }, { isEmriId: e.isEmriId, ilkParca: 'gerekmez' }));
    await say('saglam', 3);
    await say('hurda', 1);
    // Sayım, o an çalışan makineye yazılır: dünkü satır için kullanım iki gün önce başlamış olmalı.
    await o().sahip.sorgu("UPDATE uretim_emirleri_makine_kullanimi SET baslama = baslama - interval '2 days' WHERE is_emri_id = $1", [e.isEmriId]);
    // Ret, kalite kararıyla yazılan sayımdır; satırı doğrudan verilir. Sayım değişmez, dünkü ayrı satırdır.
    const ret = (adet: number, once: string) => o().sahip.sorgu(
      `INSERT INTO uretim_sayimi (emir_id, is_emri_id, istasyon_id, kisi_id, makine_id, tur, adet, zaman)
       SELECT emir_id, is_emri_id, istasyon_id, kisi_id, makine_id, 'red', $2, zaman - $3::interval FROM uretim_sayimi WHERE is_emri_id = $1 AND tur = 'saglam'`, [e.isEmriId, adet, once]);
    await ret(2, '0');
    await ret(5, '1 day');
    const p = await pano();
    assert.equal(durumu(p, y).bugunHatali, 3);
    assert.equal(durumu(p, bos).bugunHatali, 0);
  });

  test('sayılar bugünkü uçlarla aynı: günlük hedef, sapma olayları, OEE', async () => {
    const y = await yerKur();
    const e = await emirAc(y);
    await baslat(e, y);
    await tx((db) => emirSayim(db, yonetici, e.id, { tur: 'saglam', adet: 4 }, { isEmriId: e.isEmriId, ilkParca: 'gerekmez' }));
    await olayAc(e, y, 70);
    const p = await pano();
    // Kesin hedef ve plana göre fark okuma anına bağlıdır; iki okuma arasında dakika değişebilir.
    const sabit = (l: GunlukHedefCevabi['kaynaklar']) => l.map((k) => [k.tur, k.id, k.planlanan, k.yapilan, k.vardiya, k.isler.map((i) => [i.isEmriId, i.planlanan, i.yapilan])]);
    assert.deepEqual(sabit(p.hedef!.kaynaklar), sabit((await oku<GunlukHedefCevabi>('/arkon/gunluk-hedefler')).kaynaklar));
    assert.equal(p.hedef!.kaynaklar.find((k) => k.tur === 'makine' && k.id === y.makineId)!.yapilan, 4);
    const olaylar = (await oku<AnomaliOlaylariCevabi>('/arkon/anomali-olaylari')).olaylar.filter((x) => x.kapanis === null);
    assert.deepEqual(p.sapma!.olaylar, olaylar);
    assert.deepEqual(p.sapma!.isler.find((x) => x.isEmriId === e.isEmriId), { isEmriId: e.isEmriId, tur: 'sure-asimi', dakika: 70, olay: 1 });
    const bugun = p.tarih;
    // Vardiya dışında oranlar null'dur; dolu değerlerin eşitliğini oee.test.ts sabit saatle ölçer.
    const oee = (await oku<OeeCevabi>(`/oee?baslangic=${bugun}&bitis=${bugun}`)).makineler;
    const vardiyasiz = oee.filter((m) => !m.vardiyaTanimli).length;
    assert.ok(vardiyasiz > 0, 'testin makinelerine vardiya girilmedi');
    assert.equal(p.makine!.oee.vardiyasiz, vardiyasiz);
    assert.deepEqual(p.makine!.oee.makineler.map((m) => [m.makineId, m.kalite]), oee.map((m) => [m.id, m.kalite]));
  });

  test('OEE: OEE sayfasını görmeyen Pano rolü yalnız dört oranı ve karar bekleyen adedi alır', async () => {
    const { cerez: k } = await kisiKur('oeesiz', ['arkon.kalite', 'sayfa.arkon']);
    const ham = await oku<UretimPanosuCevabi>('/arkon/uretim-panosu', k);
    assert.equal((await cagir(k, `/oee?baslangic=${ham.tarih}&bitis=${ham.tarih}`)).statusCode, 403);
    assert.ok(ham.makine!.oee.makineler.length > 0);
    for (const m of ham.makine!.oee.makineler) assert.deepEqual(Object.keys(m).sort(), ['kalite', 'kararBekleyen', 'kullanilabilirlik', 'makineId', 'oee', 'performans']);
    assert.deepEqual(Object.keys(ham.makine!.oee.tesis).sort(), ['kalite', 'kullanilabilirlik', 'oee', 'performans']);
  });

  test('hazırlık: maddeler, paket ve ilk parça; paketi olmayan iş null', async () => {
    const y = await yerKur();
    const [e, paketsiz] = [await emirAc(y), await emirAc(y)];
    await tx((db) => sorgular.belgeYaz(db, 'pkgs', `tmi-ie-${String(e.isEmriId)}`, { id: `tmi-ie-${String(e.isEmriId)}`, status: 'published', plan: [{ id: 1 }] }, 1, yonetici.id));
    const p = await pano();
    const [h, bos] = [e, paketsiz].map((x) => p.hazirlik!.isler.find((i) => i.isEmriId === x.isEmriId)!);
    assert.deepEqual([h!.paket, h!.kontrolPlani, h!.ilkParca], ['published', 'bagsiz', null]);
    assert.deepEqual([bos!.paket, bos!.kontrolPlani], [null, null]);
    assert.ok(h!.maddeler.length > 0);
    assert.equal(h!.gerekli, h!.maddeler.filter((m) => m.hal !== 'gerekmez' && m.hal !== 'muaf').length);
    assert.equal(p.ozet.hazirlik!.eksikIs, p.hazirlik!.isler.filter((i) => i.maddeler.some((m) => m.hal === 'eksik')).length);
  });

  test('4714: gönderildikten sonra değişen, çizimsiz ya da uyarıyla giden paket; bölünmüş işte pay yeter, taslak ve benzer numara sayılmaz', async () => {
    const y = await yerKur();
    const [degisen, cizimsiz, payli, uyarili, taslak, duz] = [await emirAc(y), await emirAc(y), await emirAc(y), await emirAc(y), await emirAc(y), await emirAc(y)];
    const yaz = (e: Emir, govde: object, ek = '') => tx((db) => sorgular.belgeYaz(db, 'pkgs', `tmi-ie-${String(e.isEmriId)}${ek}`, { id: `tmi-ie-${String(e.isEmriId)}${ek}`, status: 'published', ...govde }, 1, yonetici.id));
    await yaz(degisen, { dirty: true, from: 'tmi', files: [], malzemeCizimleri: [{ belgeId: 1 }] });
    await yaz(cizimsiz, { dirty: false, from: 'tmi', files: [], malzemeCizimleri: [{ belgeId: 1 }] });
    await yaz(payli, { dirty: false });
    await yaz(payli, { dirty: true }, '-p2');
    await yaz(uyarili, { history: [{ v: 1, uyari: { m: ['ORN eski'] } }, { v: 2, uyari: { m: ['NC programı'] } }] });
    await yaz(taslak, { status: 'draft', dirty: true });
    await yaz(duz, { dirty: false, from: 'tmi', files: [{ id: 1 }], malzemeCizimleri: [{ belgeId: 1 }], history: [{ v: 1, uyari: { m: ['NC programı'] } }, { v: 2 }] });
    const p = await pano();
    assert.deepEqual([degisen, cizimsiz, payli, uyarili, taslak, duz].map((e) => p.hazirlik!.isler.find((i) => i.isEmriId === e.isEmriId)!).map((h) => [h.paket, h.gonderilecek, h.uyariylaGitti]), [
      ['published', 'degisti', false], ['published', 'cizimsiz', false], ['published', 'degisti', false], ['published', null, true], ['draft', null, false], ['published', null, false],
    ]);
  });

  test('5560: gönderimin anı sunucunun saatidir; geri çekilince boşalır, yeniden gönderince yeni gönderenindir, eski gönderim kendi anını korur', async () => {
    const y = await yerKur();
    const [e, eski] = [await emirAc(y), await emirAc(y)];
    const adi = (x: Emir) => `tmi-ie-${String(x.isEmriId)}`;
    const oku = async (x: Emir) => (await pano()).hazirlik!.isler.find((i) => i.isEmriId === x.isEmriId)!.gonderim!;
    const damga = (x: Emir) => o().sahip.sorgu<{ an: number | null }>("SELECT (h->>'gonderimAt')::float8 AS an FROM arkon_belge, jsonb_array_elements(govde->'history') WITH ORDINALITY AS g(h, n) WHERE depo = 'pkgs' AND kimlik = $1 ORDER BY n", [adi(x)]);
    const yaz = (x: Emir, govde: object, taban: number | null, kisi = cerez) => app.inject({
      method: 'POST', url: `/api/arkon/belgeler/pkgs/${adi(x)}/yaz`, headers: { cookie: kisi, 'istek-kimligi': randomUUID() }, payload: { govde: { id: adi(x), machine: y.kod, ...govde }, taban, kaynak: 'upn' },
    });
    // Önceden kayıtlı (damgasız) gönderim: kendi anıyla okunur.
    await tx((db) => sorgular.belgeYaz(db, 'pkgs', adi(eski), { id: adi(eski), status: 'published', version: 1, publishedAt: 1_700_000_000_000, history: [{ v: 1, at: 1_700_000_000_000, by: 'ORN Eski' }] }, 1, yonetici.id));
    assert.deepEqual(await oku(eski), { giden: 1, toplam: 1, an: new Date(1_700_000_000_000).toISOString(), kisi: 'ORN Eski', gonderilmedenAcik: false });
    assert.deepEqual(await oku(e), { giden: 0, toplam: 1, an: null, kisi: null, gonderilmedenAcik: false });
    // İstemcinin saati yıllarca geri: sütun sunucunun anını okur.
    const once = Date.now();
    const satir1 = { v: 1, at: 1000, by: 'uydurma', gonderimAt: 5 };
    const g1 = await yaz(e, { status: 'published', version: 1, publishedAt: 1000, updatedAt: 1000, history: [satir1] }, null);
    assert.equal(g1.statusCode, 200, g1.body);
    const ilk = await oku(e);
    assert.ok(Date.parse(ilk.an!) >= once && Date.parse(ilk.an!) <= Date.now(), ilk.an!);
    assert.deepEqual([ilk.giden, ilk.toplam, ilk.kisi], [1, 1, yonetici.ad]);
    const surum = async () => (await o().sahip.tek<{ surum: number }>("SELECT surum::float8 AS surum FROM arkon_belge WHERE depo = 'pkgs' AND kimlik = $1", [adi(e)]))!.surum;
    const c = await yaz(e, { status: 'draft', dirty: true, version: 1, publishedAt: 1000, updatedAt: 1000, history: [{ ...satir1, by: yonetici.ad }] }, await surum());
    assert.equal(c.statusCode, 200, c.body);
    assert.deepEqual(await oku(e), { giden: 0, toplam: 1, an: null, kisi: null, gonderilmedenAcik: false });
    assert.equal((await damga(e))[0]!.an, Date.parse(ilk.an!));
    // Başkası yeniden gönderir: an ve kişi onundur, ilk gönderimin satırı değişmez.
    const digerId = await tx((db) => yoneticiOlustur(db, { ad: 'ORN Diğer', kullaniciAdi: 'upn-diger', parola: PAROLA }));
    assert.ok(digerId > 0);
    const r = await yaz(e, { status: 'published', version: 2, publishedAt: 2000, updatedAt: 2000, history: [{ ...satir1, by: yonetici.ad }, { v: 2, at: 2000, by: 'uydurma' }] }, await surum(), await giris('upn-diger'));
    assert.equal(r.statusCode, 200, r.body);
    const son = await oku(e);
    assert.deepEqual([son.giden, son.kisi], [1, 'ORN Diğer']);
    assert.ok(Date.parse(son.an!) >= Date.parse(ilk.an!));
    assert.deepEqual((await damga(e)).map((x) => x.an), [Date.parse(ilk.an!), Date.parse(son.an!)]);
  });

  test('4714: eksikle giden son sürüm, parçalarla toplanan açık resim notu, canlı planda olmayan iş', async () => {
    const y = await yerKur();
    const [eksikli, tamamlanan, notlu, planli, birlesen] = [await emirAc(y), await emirAc(y), await emirAc(y), await emirAc(y), await emirAc(y)];
    const yaz = (depo: 'pkgs' | 'results', e: Emir, govde: object, ek = '') => tx((db) => sorgular.belgeYaz(db, depo, `tmi-ie-${String(e.isEmriId)}${ek}`, { id: `tmi-ie-${String(e.isEmriId)}${ek}`, ...govde }, 1, yonetici.id));
    const eksikle = { m: ['NC programı'], g: 'ORN gerekçe' };
    await yaz('pkgs', eksikli, { status: 'published', history: [{ v: 1 }, { v: 2, eksikle }] });
    await yaz('pkgs', tamamlanan, { status: 'published', history: [{ v: 1, eksikle }, { v: 2, eksikle: null }] });
    await yaz('results', notlu, { pins: [{ id: 'a', status: 'open' }, { id: 'b', status: 'done' }] }, '-p1');
    await yaz('results', notlu, { pins: [{ id: 'c' }] }, '-p2');
    await yaz('results', planli, { pins: [{ id: 'd', status: 'done' }] });
    // Bölmesi kaldırılmış işin eski parçası sayılmaz, kendi notu sayılır.
    await yaz('results', birlesen, { pins: [{ id: 'e' }] });
    await yaz('results', birlesen, { pins: [{ id: 'f' }, { id: 'g' }] }, '-p1');
    await o().sahip.sorgu("INSERT INTO plan_yerlesimi (is_emri_id, makine_id, baslangic, bitis, yazan_kisi_id) VALUES ($1, $2, now(), now() + interval '1 hour', $4), ($3, $2, now() + interval '2 hours', now() + interval '3 hours', $4)", [planli.isEmriId, y.makineId, notlu.isEmriId, yonetici.id]);
    await o().sahip.sorgu("INSERT INTO plan_yerlesim_parcasi (is_emri_id, parca_no, adet, makine_id, baslangic, bitis) SELECT $1, n, 5, $2, now() + interval '2 hours', now() + interval '3 hours' FROM generate_series(1, 2) n", [notlu.isEmriId, y.makineId]);
    const p = await pano();
    assert.deepEqual([eksikli, tamamlanan, notlu, planli, birlesen].map((e) => p.hazirlik!.isler.find((i) => i.isEmriId === e.isEmriId)!).map((h) => [h.eksikleGitti, h.acikNot, h.planlanmadi]), [
      [true, 0, true], [false, 0, true], [false, 2, false], [false, 0, false], [false, 1, true],
    ]);
  });

  test('4714: biten payın eskimiş paketi "değişti" saydırmaz, süren payınki saydırır; payın durumu bütün işin yerine yazılmaz', async () => {
    const y = await yerKur();
    const [biten, suren] = [await emirAc(y), await emirAc(y)];
    const kimlik = (e: Emir, ek: string) => `tmi-ie-${String(e.isEmriId)}${ek}`;
    const yaz = (e: Emir, ek: string, govde: object) => tx((db) => sorgular.belgeYaz(db, 'pkgs', kimlik(e, ek), { id: kimlik(e, ek), ...govde }, 1, yonetici.id));
    const sonuc = (e: Emir, ek: string, state: string) => tx((db) => sorgular.belgeYaz(db, 'results', kimlik(e, ek), { id: kimlik(e, ek), state }, 1, yonetici.id));
    const cizimsiz = { status: 'published', dirty: false, from: 'tmi', files: [], malzemeCizimleri: [{ belgeId: 1 }] };
    for (const e of [biten, suren]) {
      await yaz(e, '', { status: 'draft' });
      await yaz(e, '-p1', cizimsiz);
      await yaz(e, '-p2', { status: 'published', dirty: false });
    }
    await sonuc(biten, '-p1', 'done');
    await sonuc(biten, '-p2', 'running');
    await sonuc(suren, '-p1', 'running');
    const p = await pano();
    assert.deepEqual([biten, suren].map((e) => p.hazirlik!.isler.find((i) => i.isEmriId === e.isEmriId)!).map((h) => [h.paket, h.gonderilecek]), [['draft', null], ['draft', 'cizimsiz']]);
  });

  test('4714: istasyonu atanmamış açık iş yersiz gelir; biten gelmez, atanınca yerine geçer; hazırlık bölümü kapalı ya da kapsamı dar kişiye satırı da sayısı da gitmez', async () => {
    const y = await yerKur();
    const [e, biten, makineli] = [await emirAc(y), await emirAc(y), await emirAc(y)];
    const yersizYap = (x: Emir, makine: number | null = null) => o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET istasyon_id = NULL, makine_id = $2 WHERE id = $1', [x.isEmriId, makine]);
    const amir = await kisiKur('yersiz_amir', ['arkon.amir', 'sayfa.arkon']);
    const dar = await kisiKur('yersiz_dar', ['arkon.hazirlik', 'sayfa.arkon']);
    await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2)', [dar.kisi.id, merkez]);
    const hazirlikci = await kisiKur('yersiz_hazirlik', ['arkon.hazirlik', 'sayfa.arkon']);
    const once = (await pano(hazirlikci.cerez)).isler.length;
    const amirOnce = (await pano(amir.cerez)).isler.length;
    await yersizYap(e);
    await yersizYap(biten);
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now(), bitis = now(), saglam_adet = 10 WHERE id = $1", [biten.isEmriId]);
    await yersizYap(makineli, y.makineId);
    const p = await pano(hazirlikci.cerez);
    const isi = (c: UretimPanosuCevabi, x: Emir) => c.isler.find((i) => i.isEmriId === x.isEmriId);
    assert.deepEqual([isi(p, e)!.istasyonId, isi(p, e)!.istasyon, isi(p, e)!.makineler], [null, null, []]);
    assert.ok(p.hazirlik!.isler.some((h) => h.isEmriId === e.isEmriId));
    assert.equal(isi(p, biten), undefined);
    assert.deepEqual([isi(p, makineli)!.istasyonId, isi(p, makineli)!.makineler], [y.istasyonId, [y.makineId]]);
    assert.equal(p.isler.length, once - 1);

    const a = await pano(amir.cerez);
    assert.equal(a.hazirlik, null);
    assert.equal(isi(a, e), undefined);
    assert.ok(isi(a, makineli));
    assert.equal(a.isler.length, amirOnce - 2);
    const d = await pano(dar.cerez);
    assert.ok(isi(d, makineli));
    assert.equal(isi(d, e), undefined);
    assert.equal(d.hazirlik!.isler.some((h) => h.isEmriId === e.isEmriId), false);
    // Hazırlık listesi aynı kişilerde aynı kuralı uygular.
    const listede = async (k: string): Promise<boolean> => (await oku<BelgelerCevabi>('/arkon/belgeler/pkgs', k)).belgeler.some((b) => b.kimlik === `tmi-ie-${String(e.isEmriId)}`);
    assert.deepEqual([await listede(hazirlikci.cerez), await listede(dar.cerez)], [true, false]);

    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET istasyon_id = $2, makine_id = $3 WHERE id = $1', [e.isEmriId, y.istasyonId, y.makineId]);
    const son = await pano(hazirlikci.cerez);
    assert.equal(son.isler.filter((i) => i.isEmriId === e.isEmriId).length, 1);
    assert.equal(isi(son, e)!.istasyonId, y.istasyonId);
  });

  test('arıza ve bakım planı; kapsam dışı iş merkezinin makinesi, işi, hedefi, çağrısı, olayı ve arızası gelmez', async () => {
    const [ic, dis] = [await yerKur(), await yerKur(digerMerkez)];
    const [icEmir, disEmir] = [await emirAc(ic), await emirAc(dis)];
    await olayAc(disEmir, dis, 90);
    const disCagri = await cagriAc(dis);
    await belgeYaz('upn-ic', { type: 'ariza', status: 'open', st: ic.kod, title: 'ORN basınç', openedAt: Date.now() - 60_000 });
    await belgeYaz('upn-dis', { type: 'ariza', status: 'open', st: dis.kod, title: 'ORN dış', openedAt: Date.now() });
    const hepsi = await pano();
    assert.deepEqual(hepsi.bakim!.arizalar.filter((a) => a.id.startsWith('upn-')).map((a) => [a.id, a.makineId]), [['upn-ic', ic.makineId], ['upn-dis', dis.makineId]]);
    assert.ok(hepsi.isler.some((i) => i.isEmriId === disEmir.isEmriId));
    // Kapsamı olmayan kişide dış makinenin OEE satırı vardır; aşağıdaki yokluk denetimi boş kalmasın.
    assert.ok(hepsi.makine!.oee.makineler.some((m) => m.makineId === dis.makineId));
    const { kisi, cerez: k } = await kisiKur('kisitli', ['arkon.yonetici', 'sayfa.arkon']);
    await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2)', [kisi.id, merkez]);
    const p = await pano(k);
    assert.ok(p.isler.some((i) => i.isEmriId === icEmir.isEmriId));
    assert.equal(p.makineler.some((m) => m.id === dis.makineId), false);
    assert.equal(p.isler.some((i) => i.isEmriId === disEmir.isEmriId), false);
    assert.equal(p.hedef!.kaynaklar.some((x) => x.tur === 'makine' && x.id === dis.makineId), false);
    assert.equal(p.makine!.durumlar.some((d) => d.makineId === dis.makineId) || p.makine!.oee.makineler.some((m) => m.makineId === dis.makineId), false);
    assert.equal(p.makine!.cagrilar.some((x) => x.id === disCagri), false);
    assert.equal(p.sapma!.olaylar.some((x) => x.isEmriId === disEmir.isEmriId), false);
    assert.equal(p.hazirlik!.isler.some((x) => x.isEmriId === disEmir.isEmriId), false);
    assert.equal(p.bakim!.arizalar.some((a) => a.id === 'upn-dis'), false);
    assert.equal(p.ozet.makine!.toplam, p.makineler.length);
  });

  // 4714 D4b: eski Pano istasyonları gösterirdi; makinesi olmayan istasyon (montaj, kontrol) yeni panoda da kendi satırıyla durur.
  test('makinesiz istasyon kendi satırıyla gelir: işi, çağrısı ve arızası; makinesi olan ve kapsam dışı istasyon listede yoktur', async () => {
    const makinesiz = async (m = merkez, aktif = true): Promise<Yer> => {
      const y = await yerKur(m);
      await o().sahip.sorgu('UPDATE makine SET aktif = false WHERE id = $1', [y.makineId]);
      await o().sahip.sorgu('UPDATE istasyon SET aktif = $2 WHERE id = $1', [y.istasyonId, aktif]);
      return y;
    };
    const [isli, issiz, arizali, dis, kapaliBos, kapaliCagrili, makineli] = [
      await makinesiz(), await makinesiz(), await makinesiz(), await makinesiz(digerMerkez), await makinesiz(merkez, false), await makinesiz(merkez, false), await yerKur(),
    ];
    const e = await emirAc(isli, 10, { tur: 'kisi', id: yonetici.id });
    // Kişiye planlanan işin istasyonu iş başlarken yazılır; burada doğrudan verilir.
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET istasyon_id = $2 WHERE id = $1', [e.isEmriId, isli.istasyonId]);
    const [cagri, kapaliCagri, disCagri] = [await cagriAc(issiz), await cagriAc(kapaliCagrili), await cagriAc(dis)];
    await belgeYaz('upn-makinesiz', { type: 'ariza', status: 'open', st: arizali.kod, title: 'ORN tezgah lambası', openedAt: Date.now() });
    const p = await pano();
    const satir = (y: Yer, x = p) => x.istasyonlar.find((i) => i.id === y.istasyonId);
    assert.deepEqual([isli, issiz, arizali, kapaliCagrili].map((y) => [satir(y)?.kod, satir(y)?.isler, satir(y)?.dikkat]), [
      [isli.kod, [e.isEmriId], null], [issiz.kod, [], 'cagri'], [arizali.kod, [], 'ariza'], [kapaliCagrili.kod, [], 'cagri'],
    ]);
    assert.deepEqual([satir(kapaliBos), satir(makineli)], [undefined, undefined]);
    await o().sahip.sorgu("INSERT INTO vardiya_planli_durus (baslik, durus_nedeni_id, kapsam, istasyon_id, baslangic, bitis, yazan_id) VALUES ('ORN bakım', $1, 'istasyon', $2, '2026-11-10T10:00Z', '2026-11-10T11:00Z', $3)", [planliNeden, issiz.istasyonId, yonetici.id]);
    const durusla = await o().vt.okumaTx((db) => uretimPanosu(db, yonetici, Date.parse('2026-11-10T09:00:00Z')));
    assert.deepEqual([satir(issiz, durusla)?.planliDurus?.baslik, satir(arizali, durusla)?.planliDurus], ['ORN bakım', null]);
    for (const [id, y] of [[cagri, issiz], [kapaliCagri, kapaliCagrili]] as const) {
      assert.deepEqual(p.makine!.cagrilar.filter((x) => x.id === id).map((x) => [x.istasyonId, x.makineId]), [[y.istasyonId, null]]);
    }
    assert.ok(satir(dis));
    const { kisi, cerez: k } = await kisiKur('kisitli_ist', ['arkon.kalite', 'sayfa.arkon']);
    await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2)', [kisi.id, merkez]);
    const dar = await pano(k);
    assert.equal(satir(dis, dar), undefined);
    assert.equal(dar.makine!.cagrilar.some((x) => x.id === disCagri), false);
    assert.equal(satir(arizali, dar)?.dikkat, null, 'göremediği bakımın izi yok');
  });

  test('çok makineli istasyondan açılan çağrı bir kez gelir, makine seçilmez; ilk üstlenenin adı yazılır; tanınmayan istasyonun çağrısı yersizdir', async () => {
    const y = await yerKur();
    await ekle('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`${y.kod}-M2`, 'ORN tezgah', y.istasyonId]);
    const cagri = await cagriAc(y);
    const yersiz = await cagriAc({ kod: 'UPN-YOK' });
    const { cerez: k } = await kisiKur('ustlenen', ['arkon.kalite', 'sayfa.arkon']);
    // 4911: çağrıyı ancak gittiği ekibin rolündeki kişi (ya da amir) üstlenir.
    await o().sahip.sorgu("INSERT INTO bildirim_cagri_alicisi (ekip, rol_id) SELECT 'kalite', id FROM rol WHERE kod = 'gecici_ustlenen'");
    const ustlen = (cr: string, at: number) => app.inject({
      method: 'POST', url: '/api/arkon/kayitlar/calls/ekle', headers: { cookie: cr, 'istek-kimligi': randomUUID() },
      payload: { satirlar: [{ cid: randomUUID(), at, callId: cagri, team: 'kalite', phase: 'ack', machine: y.kod }], kaynak: 'upn' },
    });
    const an = Date.now();
    const [ilk, ikinci] = [await ustlen(k, an), await ustlen(cerez, an + 1000)];
    assert.equal(ilk.statusCode, 200, ilk.body);
    const p = await pano();
    const c = p.makine!.cagrilar.filter((x) => x.id === cagri);
    assert.deepEqual(c.map((x) => [x.istasyonId, x.makineId, x.ustlenildi, x.ustlenen]), [[y.istasyonId, null, true, 'ORN ustlenen']], ikinci.body);
    assert.deepEqual(p.makine!.cagrilar.filter((x) => x.id === yersiz).map((x) => [x.istasyonId, x.makineId, x.ustlenen]), [[null, null, null]]);
    assert.equal(p.ozet.makine!.acikCagri, p.makine!.cagrilar.length);
  });

  test('bugünkü plansız duruş vardiya içinde sayılır: gece vardiyası dünden sürer, planlı ve planlıya düzeltilen neden sayılmaz, vardiyasız istasyon listede yok', async () => {
    const vardiyali = async (ad: string, bas: string, bit: string): Promise<Yer> => {
      const m = await ekle('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $1) RETURNING id', [`UPN-${ad}`]);
      const v = await ekle('INSERT INTO vardiya (ad, baslangic, bitis) VALUES ($1, $2, $3) RETURNING id', [`UPN ${ad}`, bas, bit]);
      await o().sahip.sorgu('INSERT INTO vardiya_matrisi (is_merkezi_id, gun, vardiya_id) SELECT $1, g, $2 FROM generate_series(1, 7) g', [m, v]);
      return yerKur(m);
    };
    const [gunduz, gece, vardiyasiz] = [await vardiyali('GUNDUZ', '08:00', '16:00'), await vardiyali('GECE', '22:00', '06:00'), await yerKur()];
    // Duruş bir gün önce 23:00'te başlar, o gün 09:00'da biter; pano o günün 12:00'sine bakar.
    const gun = '2026-11-10';
    const saat = (dk: number) => new Date(tesisGunBasi(gun) + dk * 60_000).toISOString();
    const dur = async (y: Yer, neden: number, bas: number, bit: number): Promise<void> => {
      const e = await emirAc(y);
      const olay = await ekle(`INSERT INTO uretim_olayi (emir_id, kisi_id, istasyon_id, olay, durus_nedeni_id, zaman, is_emri_id) VALUES ($1, $2, $3, 'durdur', $4, $5, $6) RETURNING id`,
        [e.id, yonetici.id, y.istasyonId, neden === 0 ? plansizNeden : neden, saat(bas), e.isEmriId]);
      if (neden === 0) await o().sahip.sorgu("INSERT INTO uretim_olayi_duzeltmesi (olay_id, durus_nedeni_id, gerekce, yazan_kisi_id) VALUES ($1, $2, 'ORN yanlış neden', $3)", [olay, planliNeden, yonetici.id]);
      await o().sahip.sorgu("INSERT INTO uretim_olayi (emir_id, kisi_id, istasyon_id, olay, zaman, is_emri_id) VALUES ($1, $2, $3, 'devam', $4, $5)", [e.id, yonetici.id, y.istasyonId, saat(bit), e.isEmriId]);
    };
    for (const y of [gunduz, gece, vardiyasiz]) await dur(y, plansizNeden, -60, 540);
    await dur(gunduz, planliNeden, 600, 630);
    await dur(gunduz, 0, 640, 670);
    // Aradaki ayar kaydı duruşu kesmez, işin bitmesi keser.
    const kesilen = await emirAc(gunduz);
    const olayYaz = (olay: string, dk: number) => o().sahip.sorgu('INSERT INTO uretim_olayi (emir_id, kisi_id, istasyon_id, olay, zaman, is_emri_id, durus_nedeni_id) VALUES ($1, $2, $3, $4, $5, $6, $7)', [kesilen.id, yonetici.id, gunduz.istasyonId, olay, saat(dk), kesilen.isEmriId, olay === 'durdur' ? plansizNeden : null]);
    await olayYaz('durdur', 680);
    await olayYaz('ayar', 685);
    await o().sahip.sorgu("INSERT INTO uretim_kaydi (emir_id, kisi_id, istasyon_id, olay, saglam_adet, zaman, is_emri_id) VALUES ($1, $2, $3, 'bitir', 1, $4, $5)", [kesilen.id, yonetici.id, gunduz.istasyonId, saat(700), kesilen.isEmriId]);
    const p = await o().vt.okumaTx((db) => uretimPanosu(db, yonetici, Date.parse(saat(720))));
    const dakika = (y: Yer) => p.makine!.plansizDuruslar.find((x) => x.istasyonId === y.istasyonId)?.dakika;
    assert.deepEqual([dakika(gunduz), dakika(gece), dakika(vardiyasiz)], [80, 360, undefined]);
  });

  test('OEE yalnız panodaki makinelerin: bugün çalışmış pasif makinenin OEE satırı gelir, panoda görünmez', async () => {
    const y = await yerKur();
    await baslat(await emirAc(y), y);
    await o().sahip.sorgu('UPDATE makine SET aktif = false WHERE id = $1', [y.makineId]);
    const p = await pano();
    const oee = (await oku<OeeCevabi>(`/oee?baslangic=${p.tarih}&bitis=${p.tarih}`)).makineler;
    assert.ok(oee.some((m) => m.id === y.makineId), 'OEE pasif makineyi izi olduğu için listeler');
    assert.equal(p.makineler.some((m) => m.id === y.makineId), false);
    assert.equal(p.makine!.oee.makineler.some((m) => m.makineId === y.makineId), false);
  });

  test('sorgu sayısı makine ve emir sayısıyla büyümez; okuma işleminde çalışır', async () => {
    const say = (): Promise<[number, number]> => o().vt.okumaTx(async (db) => {
      let n = 0;
      const sayan = new Proxy(db, {
        get: (h, ad, alici) => {
          const d = Reflect.get(h, ad, alici) as unknown;
          if (typeof d !== 'function') return d;
          return (...x: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') n += 1; return (d as (...y: unknown[]) => unknown).apply(h, x); };
        },
      });
      return [(await uretimPanosu(sayan, yonetici)).makineler.length, n];
    });
    const ilk = await yerKur();
    await emirAc(ilk);
    const [makineOnce, once] = await say();
    for (let i = 0; i < 9; i += 1) await emirAc(await yerKur());
    const [makineSonra, sonra] = await say();
    assert.equal(makineSonra, makineOnce + 9);
    assert.equal(sonra, once, `${String(once)} -> ${String(sonra)} sorgu`);
  });
});
