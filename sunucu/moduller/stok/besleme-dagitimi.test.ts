import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { uretimEmriAc } from '../uretim-emirleri/disari.ts';
import type { IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import { emirAcildiYansit, rezerveListesi, uretimSayimiYansit } from './servis.ts';
import { bekleyenlereDagit } from './servis/uretim.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';

// 4309 D2 (Risk r1): seviyede patlatılan emrin kesilen parçası için açılan emrin çıktısı, beslediği emre ayrılır. Veriler uydurmadır.
const PAROLA = 'dogru-parola-1';
const ROL_ISLEMLERI: Record<string, string[]> = { depo: ['stok.giris', 'stok.transfer', 'stok.istek', 'stok.toplama'], operator: ['stok.istek'] };

describe('4309 D2 stok: alt parça emrinin çıktısı beslediği emre (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  let projeId = 0;
  let sira = 0;
  // Emrin kaynak rotası gerçek bir revizyondur; ürün başına bir kez, iptal durumunda açılır.
  const revizyonlar = new Map<number, number>();
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };

  async function istek<T = unknown>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<{ durum: number; govde: T }> {
    const baslik = { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: baslik, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  async function giris(ad: string): Promise<void> {
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
  }
  async function kisiEkle(ad: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [ad]);
    const yonetici = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    kisiler.set(ad, await o().vt.tx(async (db) => {
      const y = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      await rolAta(db, kisiler.get('yonetici')!, y, rol!.id);
      await rolAl(db, kisiler.get('yonetici')!, y, yonetici!.id);
      return y;
    }));
    await giris(ad);
  }
  async function kart(tur: 'hammadde' | 'yarimamul'): Promise<number> {
    sira += 1;
    await o().sahip.sorgu('INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ($1, 0) ON CONFLICT (onek) DO NOTHING', ['BIS-DNM-']);
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'BIS-DNM-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`bis-dnm-${sira}`, tur, sira, JSON.stringify({ id: `bis-dnm-${sira}`, com: { ad: `İstek deneme ${sira}`, birim: 'kg' } }), kisiler.get('yonetici')],
    ))!.no;
  }
  async function istasyon(): Promise<{ id: number; makine: number }> {
    sira += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`BIM${sira}`, 'Deneme Merkezi']);
    const ist = await o().sahip.tek<{ id: number }>('INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ($1, $2, $3, true) RETURNING id', [`BIS${sira}`, `Deneme istasyon ${sira}`, im!.id]);
    await o().sahip.sorgu("INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi WHERE kullanici_adi = 'operator'", [ist!.id]);
    const makine = await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`BM-${ist!.id}`, 'Tezgah', ist!.id]);
    return { id: ist!.id, makine: makine!.id };
  }
  let tipId = 0;
  // Emrin kaynak rotası gerçek bir revizyondur; ürün başına bir kez, iptal durumunda açılır.
  async function emirAc(urun: number, adet: number, makine: number, bilesenler: { malzemeNo: number; miktar: string }[], ek: {
    oncelik?: number; besledigiEmirId?: number; besledigiDugum?: string;
  } = {}): Promise<{ id: number; adim: number }> {
    if (tipId === 0) tipId = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('BSL-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    const rev = revizyonlar.get(urun) ?? (await o().sahip.tek<{ id: number }>(
      `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme)
       SELECT $1, 'yarimamul', 'ZZ', 'iptal', p.id, p.id, now() FROM (SELECT min(id) AS id FROM kisi) p RETURNING id`, [urun]))!.id;
    revizyonlar.set(urun, rev);
    const adim: IsEmriGirdisi = {
      sira: 1, opNo: 10, ad: 'Adım 1', operasyonTipiId: tipId, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler,
    };
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const r = await o().vt.tx((db) => uretimEmriAc(db, planlamaci, { projeId, malzemeNo: urun, adet, teslim: null, kaynakRotaRevizyonId: rev, isEmirleri: [adim], ...ek }));
    return { id: r.uretimEmriId, adim: r.isEmriIdleri[0]! };
  }
  const rezerveEt = (e: number) => o().vt.tx((db) => emirAcildiYansit(db, { uretimEmriId: e, kisiId: kisiler.get('yonetici')!, stoktanRezerve: true }));
  const rezerve = async (malzemeId: number): Promise<Map<number, number>> =>
    new Map((await o().vt.tx((db) => rezerveListesi(db, malzemeId))).rezerveler.map((x) => [x.uretimEmriId, Number(x.miktar)]));
  const sayim = (e: number, isEmriId: number, istasyonId: number, fark: string) =>
    o().vt.tx((db) => uretimSayimiYansit(db, { uretimEmriId: e, isEmriId, istasyonId, kisiId: kisiler.get('operator')!, fark }));
  const malKabul = async (malzemeId: number, miktar: string): Promise<void> => {
    const c = await istek('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId, miktar }] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };
  before(async () => {
    ortam = await testVeritabaniKur('stok_besleme');
    // 4477: "diğer" girişte GKK kartı karantinaya girer; bu dosya GKK'yı sınamaz, açtığı kartlar GKK'sız olsun.
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    await giris('yonetici');
    projeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('STOK.BSL', 'Deneme proje', $1) RETURNING id", [kisiler.get('yonetici')]))!.id;
    for (const [rol, islemler] of Object.entries(ROL_ISLEMLERI)) {
      const r = await ortam.vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rol]);
      for (const i of islemler) await ortam.vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2) ON CONFLICT DO NOTHING', [r!.id, i]);
    }
    for (const rol of ['depo', 'operator', 'planlama_proje']) await kisiEkle(rol);
    await malKabulAlaniCiz(ortam.vt);
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('r1/T3: alt emrin üretimden girişi beslediği emre ayrılır (o rezerve istemese de); daha öncelikli bekleyen almaz; fazlası serbest', async () => {
    const ym = await kart('yarimamul');
    const anaUrun = await kart('yarimamul');
    const ist = await istasyon();
    const istAlt = await istasyon();
    const ana = await emirAc(anaUrun, 2, ist.makine, [{ malzemeNo: ym, miktar: '1' }], { oncelik: 4 });
    // Daha öncelikli başka emir aynı parçayı rezerveyle bekler (açılışta stok yok).
    const oncelikli = await emirAc(anaUrun, 5, ist.makine, [{ malzemeNo: ym, miktar: '1' }], { oncelik: 1 });
    await rezerveEt(oncelikli.id);
    const alt = await emirAc(ym, 3, istAlt.makine, [], { besledigiEmirId: ana.id, besledigiDugum: '0.1' });
    assert.deepEqual([...await rezerve(ym)], []);
    await sayim(alt.id, alt.adim, istAlt.id, '3');
    assert.deepEqual([...await rezerve(ym)], [[ana.id, 2]]);
    // Bağsız emrin üretimden girişi dağıtılmaz (bugünkü gibi).
    const bagsiz = await emirAc(ym, 2, istAlt.makine, []);
    await sayim(bagsiz.id, bagsiz.adim, istAlt.id, '2');
    assert.deepEqual([...await rezerve(ym)], [[ana.id, 2]]);
  });

  test('5028 (K8): beslenen emir başlamadan dağıtılmışsa çıktı partilerine eksikleri kadar ayrılır; üretimi süren girişte sırayla', async () => {
    const ym = await kart('yarimamul');
    const anaUrun = await kart('yarimamul');
    const ist = await istasyon();
    const istAlt = await istasyon();
    const ana = await emirAc(anaUrun, 9, ist.makine, [{ malzemeNo: ym, miktar: '1' }]);
    const alt = await emirAc(ym, 12, istAlt.makine, [], { besledigiEmirId: ana.id, besledigiDugum: '0.1' });
    const surum = (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [ana.id]))!.surum;
    const c = await istek<{ altEmirIdleri: number[] }>('planlama_proje', 'POST', `/adimli-emirler/${ana.id}/partilere-dagit`, { surum, partiler: [{ adet: 6 }, { adet: 3 }] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const [a, b] = c.govde.altEmirIdleri as [number, number];
    // Depodaki başka serbest parça girişin yerine seçilmez.
    await malKabul(ym, '20');
    await sayim(alt.id, alt.adim, istAlt.id, '7');
    assert.deepEqual(new Map([...await rezerve(ym)]), new Map([[a, 6], [b, 1]]));
    await sayim(alt.id, alt.adim, istAlt.id, '5');
    assert.deepEqual(new Map([...await rezerve(ym)]), new Map([[a, 6], [b, 3]]), 'fazlası serbest');
  });

  test('5028: giriş ikisine yetmezse önce beslenen emrin kendisine, sonra kolu öncelikli de olsa ona ayrılır', async () => {
    const ym = await kart('yarimamul');
    const anaUrun = await kart('yarimamul');
    const ist = await istasyon();
    const istAlt = await istasyon();
    const ana = await emirAc(anaUrun, 6, ist.makine, [{ malzemeNo: ym, miktar: '1' }], { oncelik: 4 });
    const kol = await emirAc(anaUrun, 3, ist.makine, [{ malzemeNo: ym, miktar: '1' }], { oncelik: 1 });
    await o().sahip.sorgu('UPDATE uretim_emri SET ust_emir_id = $1, bolunme_sira = 1 WHERE id = $2', [ana.id, kol.id]);
    const alt = await emirAc(ym, 9, istAlt.makine, [], { besledigiEmirId: ana.id, besledigiDugum: '0.1' });
    await sayim(alt.id, alt.adim, istAlt.id, '7');
    assert.deepEqual(new Map([...await rezerve(ym)]), new Map([[ana.id, 6], [kol.id, 1]]));
  });

  test('5028: mal kabul ile alt emrin girişi aynı anda gelirse beslenen emre ayrılan ihtiyacı aşmaz', async () => {
    const ym = await kart('yarimamul');
    const anaUrun = await kart('yarimamul');
    const ist = await istasyon();
    const istAlt = await istasyon();
    const ana = await emirAc(anaUrun, 9, ist.makine, [{ malzemeNo: ym, miktar: '1' }]);
    const alt = await emirAc(ym, 9, istAlt.makine, [], { besledigiEmirId: ana.id, besledigiDugum: '0.1' });
    await malKabul(ym, '20');
    let birak!: () => void;
    const kapi = new Promise<void>((r) => { birak = r; });
    let ayirdi!: () => void;
    const ayrildi = new Promise<void>((r) => { ayirdi = r; });
    const kabul = o().vt.tx(async (db) => {
      await bekleyenlereDagit(db, kisiler.get('yonetici')!, [ym], { onde: new Map([[ym, new Set([ana.id])]]), haric: new Map() });
      ayirdi();
      await kapi;
    });
    await ayrildi;
    const giris9 = sayim(alt.id, alt.adim, istAlt.id, '9');
    // Giriş ayırma kilidinde beklerken kabul yazar.
    let bekliyor = false;
    for (let i = 0; i < 100 && !bekliyor; i += 1) {
      await new Promise((r) => { setTimeout(r, 20); });
      bekliyor = (await o().sahip.tek<{ v: boolean }>("SELECT EXISTS (SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND NOT granted AND database = (SELECT oid FROM pg_database WHERE datname = current_database())) AS v"))!.v;
    }
    birak();
    await Promise.all([kabul, giris9]);
    assert.ok(bekliyor);
    assert.deepEqual([...await rezerve(ym)], [[ana.id, 9]]);
  });

  test('4514 b: sınırlı yansımada beslenen emre ayrılan stoğa giren kadardır (sayım farkı değil)', async () => {
    const ym = await kart('yarimamul');
    const anaUrun = await kart('yarimamul');
    const ist = await istasyon();
    const istAlt = await istasyon();
    await malKabul(ym, '5');
    const ana = await emirAc(anaUrun, 4, ist.makine, [{ malzemeNo: ym, miktar: '1' }]);
    const alt = await emirAc(ym, 3, istAlt.makine, [], { besledigiEmirId: ana.id, besledigiDugum: '0.1' });
    await o().vt.tx((db) => uretimSayimiYansit(db, { uretimEmriId: alt.id, isEmriId: alt.adim, istasyonId: istAlt.id, kisiId: kisiler.get('operator')!, fark: '3', stokFarki: '1', stokOncesi: '0' }));
    // Sayım 3, stoğa 1 girdi: ayrılan 1; depodaki 5 serbest ana emre seçilmez. Girdisiz rota (adım planı yok, (b) yolu): yeni giriş de 1.
    assert.deepEqual([...await rezerve(ym)], [[ana.id, 1]]);
    const giris = await o().sahip.tek<{ m: string }>("SELECT sum(miktar)::text AS m FROM stok_hareketi WHERE uretim_emri_id = $1 AND tur = 'giris'", [alt.id]);
    assert.equal(Number(giris!.m), 1);
    // Eksi sınırlı fark (sayılan yansıyanın altına indi): stokOncesi 1, stokFarki -1; giriş geri alınır.
    await o().vt.tx((db) => uretimSayimiYansit(db, { uretimEmriId: alt.id, isEmriId: alt.adim, istasyonId: istAlt.id, kisiId: kisiler.get('operator')!, fark: '-3', stokFarki: '-1', stokOncesi: '1' }));
    const turler = await o().sahip.sorgu<{ tur: string; miktar: string }>('SELECT tur, miktar::text AS miktar FROM stok_hareketi WHERE uretim_emri_id = $1 AND malzeme_id = $2 ORDER BY id', [alt.id, ym]);
    assert.deepEqual(turler.map((x) => [x.tur, Number(x.miktar)]), [['giris', 1], ['geri_alma', 1]]);
  });

  test('4514 b: sayımsız uzlaştırmada (sayım farkı 0) kart bulunamazsa sayım reddedilmez, giriş emrin partisine', async () => {
    const ym = await kart('yarimamul');
    const istAlt = await istasyon();
    const alt = await emirAc(ym, 3, istAlt.makine, []);
    await o().vt.tx((db) => uretimSayimiYansit(db, { uretimEmriId: alt.id, isEmriId: alt.adim, istasyonId: istAlt.id, kisiId: kisiler.get('operator')!, fark: '0', stokFarki: '2', stokOncesi: '0', refakatPartisiId: 999_999 }));
    const g = await o().sahip.tek<{ m: string }>("SELECT sum(miktar)::text AS m FROM stok_hareketi WHERE uretim_emri_id = $1 AND tur = 'giris'", [alt.id]);
    assert.equal(Number(g!.m), 2);
    // Sayımlı olayda bulunamayan kart bugünkü gibi reddedilir.
    await assert.rejects(o().vt.tx((db) => uretimSayimiYansit(db, { uretimEmriId: alt.id, isEmriId: alt.adim, istasyonId: istAlt.id, kisiId: kisiler.get('operator')!, fark: '1', refakatPartisiId: 999_999 })));
  });

  test('Risk m1 (3977 b): yalnız alt emrin girişi kadar ayrılır; depodaki başka serbest parça ana emre kendiliğinden seçilmez', async () => {
    const ym = await kart('yarimamul');
    const anaUrun = await kart('yarimamul');
    const ist = await istasyon();
    const istAlt = await istasyon();
    await malKabul(ym, '5');
    // Ana emir rezerve istemeden açılır; 4 parça bekler, depoda 5 serbest var.
    const ana = await emirAc(anaUrun, 4, ist.makine, [{ malzemeNo: ym, miktar: '1' }]);
    const alt = await emirAc(ym, 2, istAlt.makine, [], { besledigiEmirId: ana.id, besledigiDugum: '0.1' });
    assert.deepEqual([...await rezerve(ym)], []);
    await sayim(alt.id, alt.adim, istAlt.id, '2');
    // 4 değil 2: giriş kadar; depodaki 5 serbest kalır.
    assert.deepEqual([...await rezerve(ym)], [[ana.id, 2]]);
  });

  test('Rezerv: alt emir kendi bileşenini rezerve eder, ana emrin rezervesi değişmez', async () => {
    const hm = await kart('hammadde');
    const ym = await kart('yarimamul');
    const anaUrun = await kart('yarimamul');
    const ist = await istasyon();
    await malKabul(hm, '10');
    const ana = await emirAc(anaUrun, 2, ist.makine, [{ malzemeNo: hm, miktar: '1' }, { malzemeNo: ym, miktar: '1' }]);
    await rezerveEt(ana.id);
    assert.deepEqual([...await rezerve(hm)], [[ana.id, 2]]);
    const alt = await emirAc(ym, 3, ist.makine, [{ malzemeNo: hm, miktar: '1' }], { besledigiEmirId: ana.id, besledigiDugum: '0.1' });
    await rezerveEt(alt.id);
    assert.deepEqual(new Map([...await rezerve(hm)]), new Map([[ana.id, 2], [alt.id, 3]]));
  });
});
