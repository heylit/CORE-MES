import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { acikEmirKimlikleri, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import type { IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import * as servis from './servis.ts';
import { ilkAdimlar } from './servis/emir-isleri.ts';
import { emirIsi, isEylemleriniSuz } from './kurallar.ts';
import { emirAcildiYansit } from './servis.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { EmirMalzemeHazirlaCevabi, IslerCevabi, UretimEmriIsleriCevabi } from '#paylasilan/sozlesme/stok.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';

// 4638 D3 (karar 4638 a, madde 3-4): emir açılınca emrin ilk adım malzemesi izlenir; Malzeme hazırla istek açar ve hazırlar (tek işlem).
// 4655 D5: emir satırı Depo işlerinden kalktı (Üretim emri işleri sayfasında); satırın kuralı aynıdır. Veriler uydurmadır.
const PAROLA = 'dogru-parola-1';
const ROL_ISLEMLERI: Record<string, string[]> = { depo: ['stok.giris', 'stok.transfer', 'stok.istek', 'stok.toplama'], operator: ['stok.istek'], sevkiyat: ['stok.transfer'] };

describe('4638 D3 stok: emrin ilk adım malzemesi ve Malzeme hazırla (gerçek PostgreSQL)', () => {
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
    oncelik?: number; besledigiEmirId?: number; besledigiDugum?: string; kaynak?: IsEmriGirdisi['kaynak'];
  } = {}): Promise<{ id: number; adim: number }> {
    if (tipId === 0) tipId = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('BSL-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    const rev = revizyonlar.get(urun) ?? (await o().sahip.tek<{ id: number }>(
      `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme)
       SELECT $1, 'yarimamul', 'ZZ', 'iptal', p.id, p.id, now() FROM (SELECT min(id) AS id FROM kisi) p RETURNING id`, [urun]))!.id;
    revizyonlar.set(urun, rev);
    const adim: IsEmriGirdisi = {
      sira: 1, opNo: 10, ad: 'Adım 1', operasyonTipiId: tipId, kaynak: ek.kaynak ?? { tur: 'makine', id: makine }, ayarSuresiDk: ek.kaynak ? null : '10', birimSureDk: ek.kaynak ? null : '1',
      terminGun: ek.kaynak ? 3 : null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler,
    };
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const r = await o().vt.tx((db) => uretimEmriAc(db, planlamaci, { projeId, malzemeNo: urun, adet, teslim: null, kaynakRotaRevizyonId: rev, isEmirleri: [adim], ...(({ kaynak: _k, ...geri }) => geri)(ek) }));
    return { id: r.uretimEmriId, adim: r.isEmriIdleri[0]! };
  }
  const rezerveEt = (e: number) => o().vt.tx((db) => emirAcildiYansit(db, { uretimEmriId: e, kisiId: kisiler.get('yonetici')!, stoktanRezerve: true }));
  const malKabul = async (malzemeId: number, miktar: string): Promise<void> => {
    const c = await istek('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId, miktar }] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };
  const isler = async (kim = 'depo'): Promise<IslerCevabi> => {
    const c = await istek<IslerCevabi>(kim, 'GET', '/stok/isler');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde;
  };
  // Emrin ilk adım satırı (durum, açıklama, yetkiye göre düğme): Üretim emri işlerindeki malzeme özetinin kuralı.
  const emirSatiri = async (e: number, kim = 'depo') => {
    const k = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get(kim)!)))!;
    const [a] = await o().vt.tx(async (db) => ilkAdimlar(db, await acikEmirKimlikleri(db, e)));
    const s = a === undefined ? null : emirIsi(a.girdi);
    return s === null ? undefined : isEylemleriniSuz(s, k.islemler);
  };
  const ueIsleri = async (kim = 'depo'): Promise<UretimEmriIsleriCevabi> => {
    const c = await istek<UretimEmriIsleriCevabi>(kim, 'GET', '/stok/uretim-emri-isleri');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde;
  };
  const hazirla = (e: number, kimlik: string, kim = 'depo') => istek<EmirMalzemeHazirlaCevabi>(kim, 'POST', `/stok/uretim-emirleri/${e}/malzeme-hazirla`, { kaynakKimligi: kimlik });
  const istekler = (e: number) => o().sahip.sorgu<{ id: number; durum: string; miktar: string; uretim_emri_id: number; istasyon_id: number | null }>(
    'SELECT id, durum, miktar::text, uretim_emri_id, istasyon_id FROM stok_malzeme_istegi WHERE uretim_emri_id = $1 ORDER BY id', [e]);
  before(async () => {
    ortam = await testVeritabaniKur('stok_emir_isleri');
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    await giris('yonetici');
    projeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('STOK.EMI', 'Deneme proje', $1) RETURNING id", [kisiler.get('yonetici')]))!.id;
    for (const [rol, islemler] of Object.entries(ROL_ISLEMLERI)) {
      const r = await ortam.vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rol]);
      for (const i of islemler) await ortam.vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2) ON CONFLICT DO NOTHING', [r!.id, i]);
    }
    // Risk 2: iki yetki ayrı; sevkiyat yalnız stok.transfer taşır, operatör yalnız stok.istek.
    await ortam.sahip.sorgu("DELETE FROM rol_islemi WHERE islem = 'stok.istek' AND rol_id = (SELECT id FROM rol WHERE kod = 'sevkiyat')");
    await ortam.sahip.sorgu("DELETE FROM rol_islemi WHERE islem = 'stok.transfer' AND rol_id = (SELECT id FROM rol WHERE kod = 'operator')");
    for (const rol of ['depo', 'operator', 'sevkiyat', 'planlama_proje']) await kisiEkle(rol);
    await malKabulAlaniCiz(ortam.vt);
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('4638 D3-3: emir açılınca ilk HM adımının satırı doğar (Malzeme bekliyor, Malzeme hazırla); hammaddesiz emir satır açmaz', async () => {
    const hm = await kart('hammadde');
    const ym = await kart('yarimamul');
    const ist = await istasyon();
    const emir = await emirAc(await kart('yarimamul'), 4, ist.makine, [{ malzemeNo: hm, miktar: '2.5' }]);
    const s = await emirSatiri(emir.id);
    assert.ok(s, 'emir satırı var');
    assert.equal(s.tur, 'uretim');
    assert.equal(s.ozet, 'İlk HM adımı OP 10');
    assert.equal(Number(s.miktar), 10);
    assert.equal(s.birim, 'kg');
    assert.equal(s.durum, 'Malzeme bekliyor');
    assert.match(s.nereye ?? '', /^Deneme istasyon /);
    assert.deepEqual(s.eylemler, [{ anahtar: 'malzeme-hazirla', kayitId: emir.id }]);
    const yalnizYm = await emirAc(await kart('yarimamul'), 1, ist.makine, [{ malzemeNo: ym, miktar: '1' }]);
    assert.equal(await emirSatiri(yalnizYm.id), undefined, 'hammaddesiz emir satır açmaz');
  });

  test('4638 D3-3: rezerve varsa durum Rezerve var, açıklamada mal kabul fişi', async () => {
    const hm = await kart('hammadde');
    const ist = await istasyon();
    const emir = await emirAc(await kart('yarimamul'), 3, ist.makine, [{ malzemeNo: hm, miktar: '1' }]);
    await rezerveEt(emir.id);
    await malKabul(hm, '3');
    const s = await emirSatiri(emir.id);
    assert.equal(s?.durum, 'Rezerve var');
    assert.match(s?.aciklama ?? '', /Rezerve 3(\.000)? kg \(RZ-\d{6}\)/);
  });

  // Test bakışı (Bütün yollar c): partilere dağıtılmış ana emir (üst kayıt) satır açmaz, her parti kendi satırını açar.
  test('4638 D3-3 (Test c): üst kayıt satır açmaz, partiler kendi satırını açar', async () => {
    const hm = await kart('hammadde');
    const ist = await istasyon();
    const ust = await emirAc(await kart('yarimamul'), 4, ist.makine, [{ malzemeNo: hm, miktar: '1' }]);
    assert.ok(await emirSatiri(ust.id));
    const surum = (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [ust.id]))!.surum;
    const d = await istek<{ altEmirIdleri: number[] }>('planlama_proje', 'POST', `/adimli-emirler/${ust.id}/partilere-dagit`, { partiler: [{ adet: 2 }, { adet: 2 }], surum });
    assert.equal(d.durum, 200, JSON.stringify(d.govde));
    assert.equal(await emirSatiri(ust.id), undefined);
    // Üst kayıt kaynakta da elenir (adedi partilere geçse de tek savunma ihtiyaca bırakılmaz).
    const acik = await o().vt.tx((db) => acikEmirKimlikleri(db));
    assert.ok(!acik.some((x) => x.id === ust.id) && d.govde.altEmirIdleri.every((k) => acik.some((x) => x.id === k)));
    for (const k of d.govde.altEmirIdleri) assert.equal((await emirSatiri(k))?.eylemler[0]?.anahtar, 'malzeme-hazirla', `parti ${k}`);
  });

  // Test bakışı (b): ilk hammadde adımı fasonda olan emir de satır açar; fason gidişi emrin altında kendi eylemiyle (Gönder) durur.
  test('4638 D3-3 (Test b): ilk HM adımı fason olan emirde satır ve Malzeme hazırla; 4655 D5: fason gidişi Depo işlerinde kendi satırında', async () => {
    const firma = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('Deneme Fasoncu', 'tedarikci', $1, true) RETURNING id", [kisiler.get('yonetici')]))!.id;
    const hm = await kart('hammadde');
    const ist = await istasyon();
    const emir = await emirAc(await kart('yarimamul'), 2, ist.makine, [{ malzemeNo: hm, miktar: '1' }], { kaynak: { tur: 'fason', id: firma } });
    const s = await emirSatiri(emir.id);
    assert.equal(s?.durum, 'Malzeme bekliyor');
    assert.deepEqual(s?.eylemler, [{ anahtar: 'malzeme-hazirla', kayitId: emir.id }]);
    const g = await app.inject({ method: 'GET', url: '/api/oturum', headers: { cookie: cerezler.get('depo') ?? '' } });
    const depocu = (g.json() as { kullanici: Kullanici }).kullanici;
    const sevk = async (): Promise<IslerCevabi['satirlar']> => [{
      anahtar: 'sevk:9101', tur: 'sevk', no: 'ORN', ozet: 'Depodan çıkacak', malzeme: 'Deneme', miktar: '2', birim: null, nereden: 'Depo', nereye: 'Deneme Fasoncu',
      aciklama: 'ORN', durum: 'Bekliyor', ton: 'bilgi', zaman: null, eylemler: [{ anahtar: 'sevk-et', kayitId: 9101 }], etiket: null,
      ...{ emirId: emir.id, opNo: 10, isEmriId: emir.adim, fasonGidisi: true },
    }];
    const c = await o().vt.tx((db) => servis.isler(db, depocu, { ...servis.IS_OKUYUCULARI, sevk }));
    assert.ok(!c.satirlar.some((x) => x.anahtar === `emir:${emir.id}`), 'emir satırı yok');
    const f = c.satirlar.filter((x) => x.emir?.id === emir.id);
    assert.equal(f.length, 1, c.satirlar.map((x) => x.anahtar).join(', '));
    assert.equal(f[0]!.ust ?? null, null);
    assert.deepEqual(f[0]!.eylemler, [{ anahtar: 'sevk-et', kayitId: 9101 }]);
    // İstasyonsuz emirde de hazırlanır; istek istasyonsuz açılır.
    const h = await hazirla(emir.id, randomUUID());
    assert.equal(h.durum, 200, JSON.stringify(h.govde));
    assert.deepEqual((await istekler(emir.id)).map((x) => [x.durum, x.istasyon_id]), [['hazirlaniyor', null]]);
  });

  // 4643: emre bağlı iş satırında malzemenin kalitesi ve ölçüsü karttan; kartta yoksa null (4655 D5: emir satırı yerine istek satırı).
  test('4643: iş satırında malzeme kalitesi ve ölçüsü', async () => {
    const hm = await kart('hammadde');
    const ist = await istasyon();
    const emir = await emirAc(await kart('yarimamul'), 2, ist.makine, [{ malzemeNo: hm, miktar: '1' }]);
    await malKabul(hm, '5');
    const c = await istek<{ istek: { id: number } }>('operator', 'POST', '/stok/malzeme-istekleri/ac',
      { malzemeId: hm, miktar: '2', istasyonId: ist.id, uretimEmriId: emir.id, not: null, kaynakKimligi: randomUUID() });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const satir = async () => (await isler()).satirlar.find((x) => x.anahtar === `istek:${c.govde.istek.id}`);
    assert.deepEqual([(await satir())?.kalite, (await satir())?.olcu], [null, null]);
    await o().sahip.sorgu(`UPDATE malzeme_katalog_karti SET kalite_adi = 'S235 deneme', kayit = kayit || '{"form":"cubuk","dims":{"d":50,"l":3000}}'::jsonb
      WHERE no = $1`, [hm]);
    const s = await satir();
    assert.deepEqual([s?.kalite, s?.olcu], ['S235 deneme', 'Ø50×3000 mm']);
  });

  test('4638 D3-5: Malzeme hazırla tek işlemde istek açar ve hazırlar; aynı kimlik aynı isteği döner; satır teslime geçer; iptalden sonra yeni basış yeni istek', async () => {
    const hm = await kart('hammadde');
    const ist = await istasyon();
    const emir = await emirAc(await kart('yarimamul'), 4, ist.makine, [{ malzemeNo: hm, miktar: '1.5' }]);
    const k1 = randomUUID();
    const c = await hazirla(emir.id, k1);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal(c.govde.istekler.length, 1);
    const [i] = await istekler(emir.id);
    assert.equal(i?.durum, 'hazirlaniyor');
    assert.equal(Number(i?.miktar), 6);
    assert.equal(i?.istasyon_id, ist.id);
    // Aynı basış (tekrar): yeni istek açılmaz, aynısı döner.
    const tekrar = await hazirla(emir.id, k1);
    assert.equal(tekrar.durum, 200);
    assert.deepEqual(tekrar.govde.istekler.map((x) => x.id), [i!.id]);
    assert.equal((await istekler(emir.id)).length, 1);
    // Yeni basış, açık istek varken: eksik kalmadı.
    assert.equal((await hazirla(emir.id, randomUUID())).durum, 409);
    const s = await emirSatiri(emir.id);
    assert.equal(s?.durum, 'Hazırlanıyor');
    assert.deepEqual(s?.eylemler, [{ anahtar: 'teslim-et', kayitId: i!.id }]);
    // Risk 3: istek iptal edilince yeni basış yeni istek açar.
    const surum = (await o().sahip.tek<{ surum: number }>('SELECT surum FROM stok_malzeme_istegi WHERE id = $1', [i!.id]))!.surum;
    assert.equal((await istek('depo', 'POST', `/stok/malzeme-istekleri/${i!.id}/iptal-et`, { surum })).durum, 200);
    assert.equal((await emirSatiri(emir.id))?.durum, 'Malzeme bekliyor');
    const yeni = await hazirla(emir.id, randomUUID());
    assert.equal(yeni.durum, 200, JSON.stringify(yeni.govde));
    assert.notEqual(yeni.govde.istekler[0]?.id, i!.id);
    assert.deepEqual((await istekler(emir.id)).map((x) => x.durum), ['iptal', 'hazirlaniyor']);
  });

  test('4638 D3-5 (Risk D3): iki kişi aynı anda ayrı basışla hazırlarsa tek istek seti açılır, ikinci 409', async () => {
    const hm = await kart('hammadde');
    const ist = await istasyon();
    const emir = await emirAc(await kart('yarimamul'), 4, ist.makine, [{ malzemeNo: hm, miktar: '1.5' }]);
    // Kilit testte tutulurken iki basış da beklemeye girer; bırakılınca aynı anda yarışırlar.
    let iki: Promise<Awaited<ReturnType<typeof hazirla>>[]> | undefined;
    await o().vt.tx(async (db) => {
      await islemKilidiAl(db, 'stok.emir-malzeme-hazirla', emir.id);
      iki = Promise.all([hazirla(emir.id, randomUUID()), hazirla(emir.id, randomUUID())]);
      await new Promise((r) => setTimeout(r, 300));
    });
    const sonuclar = await iki!;
    assert.deepEqual(sonuclar.map((c) => c.durum).sort(), [200, 409], JSON.stringify(sonuclar.map((c) => c.govde)));
    assert.equal((await istekler(emir.id)).length, 1);
  });

  test('4638 D3-5 (Risk 2): hazırlama reddedilirse istek de açılmaz (aynı işlem)', async () => {
    const hm = await kart('hammadde');
    const ist = await istasyon();
    const emir = await emirAc(await kart('yarimamul'), 2, ist.makine, [{ malzemeNo: hm, miktar: '1' }]);
    await o().sahip.sorgu(`CREATE FUNCTION deneme_hazirla_reddi() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF NEW.durum = 'hazirlaniyor' THEN RAISE EXCEPTION 'deneme: hazırlama reddedildi'; END IF; RETURN NEW; END $$`);
    await o().sahip.sorgu('CREATE TRIGGER deneme_hazirla_reddi BEFORE UPDATE ON stok_malzeme_istegi FOR EACH ROW EXECUTE FUNCTION deneme_hazirla_reddi()');
    try {
      const c = await hazirla(emir.id, randomUUID());
      assert.notEqual(c.durum, 200);
      assert.deepEqual(await istekler(emir.id), [], 'istek geri döndü');
    } finally {
      await o().sahip.sorgu('DROP TRIGGER deneme_hazirla_reddi ON stok_malzeme_istegi');
      await o().sahip.sorgu('DROP FUNCTION deneme_hazirla_reddi()');
    }
  });

  test('4638 D3-5 (Risk 2): stok.transfer var stok.istek yok -> 403, istek yok, düğme yok; stok.transfer yok -> 403', async () => {
    const hm = await kart('hammadde');
    const ist = await istasyon();
    const emir = await emirAc(await kart('yarimamul'), 2, ist.makine, [{ malzemeNo: hm, miktar: '1' }]);
    assert.equal((await hazirla(emir.id, randomUUID(), 'sevkiyat')).durum, 403);
    assert.equal((await hazirla(emir.id, randomUUID(), 'operator')).durum, 403);
    assert.deepEqual(await istekler(emir.id), []);
    assert.deepEqual((await emirSatiri(emir.id, 'sevkiyat'))?.eylemler, [], 'sevkiyatta Malzeme hazırla düğmesi yok');
    assert.deepEqual((await emirSatiri(emir.id))?.eylemler, [{ anahtar: 'malzeme-hazirla', kayitId: emir.id }]);
    // 4655 D5: Üretim emri işlerinde de düğme yalnız iki yetkiyi taşıyana (sayfayı stok.transfer ile okuyan sevkiyat görmez).
    const sevkiyatci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('sevkiyat')!)))!;
    const ue = await o().vt.tx((db) => servis.uretimEmriIsleri(db, sevkiyatci));
    assert.equal(ue.satirlar.find((x) => x.emirId === emir.id)?.siradaki, null);
    assert.equal(ue.satirlar.find((x) => x.emirId === emir.id)?.malzeme?.durum, 'Malzeme bekliyor');
    assert.deepEqual((await ueIsleri()).satirlar.find((x) => x.emirId === emir.id)?.siradaki, { anahtar: 'malzeme-hazirla', kayitId: emir.id });
  });

  test('4655 D5: Depo işlerinde emir satırı yok; emre bağlı açık istek kendi satırında kendi Teslim düğmesiyle; Üretim emri işlerinde aynı istek', async () => {
    const hm = await kart('hammadde');
    const ist = await istasyon();
    const emir = await emirAc(await kart('yarimamul'), 2, ist.makine, [{ malzemeNo: hm, miktar: '1' }]);
    await malKabul(hm, '5');
    const c = await istek<{ istek: { id: number } }>('operator', 'POST', '/stok/malzeme-istekleri/ac',
      { malzemeId: hm, miktar: '2', istasyonId: ist.id, uretimEmriId: emir.id, not: null, kaynakKimligi: randomUUID() });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const l = await isler();
    assert.ok(!l.satirlar.some((s) => s.tur === 'uretim' || s.anahtar.startsWith('emir:')), l.satirlar.map((s) => s.anahtar).join(', '));
    assert.equal(l.sayilar.uretim, 0);
    assert.ok(!l.okunamayanlar.includes('uretim'));
    const alt = l.satirlar.find((s) => s.anahtar === `istek:${c.govde.istek.id}`);
    assert.equal(alt?.ust ?? null, null);
    assert.equal(alt?.emir?.id, emir.id);
    assert.deepEqual(alt?.eylemler, [{ anahtar: 'teslim-et', kayitId: c.govde.istek.id }], 'düğme kendi satırında');
    const ue = (await ueIsleri()).satirlar.find((x) => x.emirId === emir.id);
    assert.equal(ue?.malzeme?.durum, 'İstek açık');
    assert.deepEqual(ue?.siradaki, { anahtar: 'teslim-et', kayitId: c.govde.istek.id });
  });

  test('4638 D4-6: emir satırında ilk HM malzemesinin tedariki: talepte talep no ve durumu, siparişte sipariş no ve termin', async () => {
    const hm = await kart('hammadde');
    const hm2 = await kart('hammadde');
    const ist = await istasyon();
    const emir = await emirAc(await kart('yarimamul'), 2, ist.makine, [{ malzemeNo: hm, miktar: '1' }, { malzemeNo: hm2, miktar: '1' }]);
    const s = o().sahip;
    const talep = async (durum: string, malzeme: number, siparis?: { no: string; teslim: string }) => {
      sira += 1;
      const [t, kl, tk, katalog] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
      await s.sorgu(`INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum, iptal_nedeni, uretim_emri_id)
                     VALUES ($1, 2099, $2, 'Deneme talep', $3, $3, $4, '', $5)`, [t, 90000 + sira, kisiler.get('yonetici'), durum, emir.id]);
      await s.sorgu('INSERT INTO satin_alma_katalog (id, malzeme_no) VALUES ($1, $2)', [katalog, malzeme]);
      await s.sorgu("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, katalog_id, miktar, birim) VALUES ($1, $2, 1, 'Deneme kalem', $3, 10, 'kg')", [t, kl, katalog]);
      if (siparis) {
        const ted = (await s.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, aktif, olusturan_id) VALUES ('Deneme Tedarik', 'tedarikci', true, $1) RETURNING id", [kisiler.get('yonetici')]))!.id;
        await s.sorgu('INSERT INTO satin_alma_tedarikci (firma_id) VALUES ($1) ON CONFLICT DO NOTHING', [ted]);
        await s.sorgu("INSERT INTO satin_alma_teklif (talep_id, id, firma_id, para_birimi, teklif_tarihi) VALUES ($1, $2, $3, 'TRY', current_date)", [t, tk, ted]);
        await s.sorgu("INSERT INTO satin_alma_karar (talep_id, mod, karar_tarihi) VALUES ($1, 'bolunmus', current_date)", [t]);
        await s.sorgu('INSERT INTO satin_alma_siparis (talep_id, teklif_id, no, beklenen_teslim) VALUES ($1, $2, $3, $4)', [t, tk, siparis.no, siparis.teslim]);
        await s.sorgu("INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim) VALUES ($1, $2, $3, 10, 'kg')", [t, tk, kl]);
      }
      return (await s.tek<{ no: string }>('SELECT no FROM satin_alma_talep WHERE id = $1', [t]))!.no;
    };
    const tl = await talep('teklif_isteniyor', hm);
    await talep('siparis_verildi', hm2, { no: 'SP-2099-045', teslim: '2099-03-01' });
    const a = (await emirSatiri(emir.id))?.aciklama ?? '';
    assert.ok(a.includes(`Talep ${tl}: teklif isteniyor`), a);
    assert.ok(a.includes('Sipariş SP-2099-045, termin 2099-03-01'), a);
  });
});
