import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import type { FastifyInstance } from 'fastify';
import { pfmeaGetir, pfmeaYayinGetir } from './servis.ts';
import { modulOrnekVerileriniKesfet, ornekVeriYukle } from '#cekirdek/ornek-veri.ts';
import type { OrnekVeriTanimi } from '#cekirdek/ornek-veri.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { pfmeaCevabi, pfmeaYayinCevabi, prosesPanoCevabi, prosesPanoHalkalariCevabi, type PfmeaAksiyonKaydi, type PfmeaAksiyonu, type PfmeaApKurali, type PfmeaCevabi, type PfmeaSatirGirdisi } from '#paylasilan/sozlesme/proses.ts';
import type { AdimGirdisi, RevizyonAyrintisi, UrunRevizyonlariCevabi } from '#paylasilan/sozlesme/rota.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { parcaninPfmeaYayinlari, pfmeaKontrolKaynagi, prosesEcoKapisiKaydet, type ProsesEcoKapisiGirdisi } from './disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { ornekMalzemeNo } from '../malzemeler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { yururlukteOperasyonlar } from '../rota/disari.ts';
import { VARSAYILAN_AP_KURALLARI } from '#paylasilan/pfmea.ts';
import { oncekiGerekceler, type GorevliAksiyon, aksiyonGorevIslemi, apKurallariReddi, eylemOnceligi, pfmeaPanoOzeti, pfmeaReddi, pfmeaYapiReddi, zincirOgeReddi } from './kurallar.ts';
import { pfmeaPanoSatirlari } from './sorgular.ts';

// PFMEA (3848-2): parça başına tek kayıt, satırlar rotanın operasyonuna ve Kalite Merkezi balonuna bağlı; AP ayar tablosundan.
const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T }

const kural = (s: [number, number], o: [number, number], d: [number, number], oncelik: PfmeaApKurali['oncelik']): PfmeaApKurali =>
  ({ siddet: s, olasilik: o, tespit: d, oncelik });

describe('PFMEA kuralları (saf)', () => {
  const kurallar = [kural([9, 10], [1, 10], [1, 10], 'yuksek'), kural([1, 8], [5, 10], [1, 10], 'orta'), kural([1, 10], [1, 10], [1, 10], 'dusuk')];
  test('PF-1 AP: ilk uyan kural; puan eksikse ya da kural uymazsa null', () => {
    assert.equal(eylemOnceligi(kurallar, 9, 1, 1), 'yuksek');
    assert.equal(eylemOnceligi(kurallar, 5, 6, 3), 'orta');
    assert.equal(eylemOnceligi(kurallar, 5, 2, 3), 'dusuk');
    assert.equal(eylemOnceligi(kurallar, 5, null, 3), null);
    assert.equal(eylemOnceligi([], 9, 9, 9), null);
    assert.equal(eylemOnceligi([kural([9, 10], [9, 10], [9, 10], 'yuksek')], 8, 9, 9), null, 'sınırın dışı uymaz');
    assert.equal(eylemOnceligi([kural([9, 10], [9, 10], [9, 10], 'yuksek')], 10, 10, 10), 'yuksek', 'üst sınır dahil');
  });
  test('PF-1b son yayının gerekçesi operasyonla taşınır: araya adım girip numara kayınca yeni operasyona önerilmez (4967 PR-1)', () => {
    const son = [{ operasyonId: 7, gerekce: 'ORN yıkama' }];
    assert.deepEqual(oncekiGerekceler([{ opNo: 10, operasyonId: 5 }, { opNo: 20, operasyonId: 7 }], son), [{ opNo: 20, gerekce: 'ORN yıkama' }]);
    assert.deepEqual(oncekiGerekceler([{ opNo: 10, operasyonId: 5 }, { opNo: 20, operasyonId: 9 }, { opNo: 30, operasyonId: 7 }], son), [{ opNo: 30, gerekce: 'ORN yıkama' }]);
    assert.deepEqual(oncekiGerekceler([{ opNo: 20, operasyonId: 9 }], son), [], 'rotadan kalkan operasyon');
  });
  test('PF-2 AP aralığı ters olamaz; olmayan balon, açık aksiyonda tamamlanma, tamamlanmamış zincirde sonraki puan, eksik sonraki puan reddedilir', () => {
    assert.equal(apKurallariReddi(kurallar), null);
    assert.notEqual(apKurallariReddi([kural([5, 4], [1, 10], [1, 10], 'orta')]), null);
    const bos = { balonNo: null, aksiyonlar: [] as { durum: string; tamamlanma: string | null }[], sonraSiddet: null, sonraOlasilik: null, sonraTespit: null };
    const tamamA = { durum: 'tamam', tamamlanma: '2026-12-01' };
    assert.equal(pfmeaReddi([bos, { ...bos, balonNo: 2 }], new Set([2])), null);
    assert.equal(pfmeaReddi([bos, { ...bos, balonNo: 3 }], new Set([2]))?.alan, 'satirlar.1.balonNo');
    assert.equal(pfmeaReddi([{ ...bos, aksiyonlar: [{ durum: 'acik', tamamlanma: '2026-12-01' }] }], new Set())?.alan, 'satirlar.0.aksiyonlar.0.tamamlanma');
    assert.notEqual(pfmeaReddi([{ ...bos, aksiyonlar: [{ durum: 'acik', tamamlanma: null }], sonraSiddet: 9, sonraOlasilik: 2, sonraTespit: 3 }], new Set()), null);
    assert.notEqual(pfmeaReddi([{ ...bos, aksiyonlar: [tamamA], sonraSiddet: 9, sonraOlasilik: null, sonraTespit: 3 }], new Set()), null);
    assert.equal(pfmeaReddi([{ ...bos, aksiyonlar: [tamamA, { durum: 'iptal', tamamlanma: null }], sonraSiddet: 9, sonraOlasilik: 2, sonraTespit: 3 }], new Set()), null);
  });
  test('PG-1 aksiyonun görevi: açık, sorumlusu seçili ve son günlü aksiyon görev açar; dokunulmadan kaydedilen açmaz; görevi kapanan yalnız kişi, gün ya da durum değişince açar (4967)', () => {
    const a = { metin: 'ORN', durum: 'acik', sonGun: '2027-01-10', sorumluKisiId: 5, gorevId: null as number | null };
    const g = { ...a, gorevId: 40 };
    assert.deepEqual([a, { ...a, sorumluKisiId: null }, { ...a, sonGun: null }, { ...a, durum: 'tamam' }].map((x) => aksiyonGorevIslemi(x, null, null)), ['ac', 'yok', 'yok', 'yok']);
    const dene = (yeni: Partial<GorevliAksiyon>, durum: string, eski: Partial<GorevliAksiyon> = {}) => aksiyonGorevIslemi({ ...g, ...yeni }, { ...g, ...eski }, durum);
    assert.deepEqual([dene({}, 'yapilacak'), dene({}, 'bitti'), dene({}, 'iptal')], ['yok', 'yok', 'yok']);
    assert.deepEqual([dene({ metin: 'ORN 2' }, 'suruyor'), dene({ sorumluKisiId: 6 }, 'suruyor'), dene({ sonGun: '2027-02-01' }, 'kontrolde')], ['guncelle', 'guncelle', 'guncelle']);
    assert.deepEqual([dene({ metin: 'ORN 2' }, 'bitti'), dene({ sorumluKisiId: 6 }, 'bitti'), dene({ sonGun: '2027-02-01' }, 'iptal'), dene({}, 'bitti', { durum: 'tamam' })], ['yok', 'ac', 'ac', 'ac']);
    assert.deepEqual([dene({ metin: 'ORN 2' }, 'geri-cevrildi'), dene({ sorumluKisiId: 6 }, 'geri-cevrildi')], ['yok', 'guncelle']);
    assert.deepEqual([dene({ durum: 'tamam' }, 'suruyor'), dene({ durum: 'tamam' }, 'bitti'), dene({ durum: 'iptal' }, 'yapilacak')], ['bitir', 'yok', 'iptal']);
    assert.deepEqual([dene({ sorumluKisiId: null }, 'yapilacak'), dene({ sonGun: null }, 'yapilacak')], ['birak', 'birak']);
  });

  test('PS-1 varsayılan AP tablosu: her S, O, D birleşimi tek kurala düşer; örnek hücreler el kitabı tablosuyla', () => {
    for (let s = 1; s <= 10; s += 1) for (let o = 1; o <= 10; o += 1) for (let d = 1; d <= 10; d += 1) {
      const uyan = VARSAYILAN_AP_KURALLARI.filter((k) => k.siddet[0] <= s && s <= k.siddet[1] && k.olasilik[0] <= o && o <= k.olasilik[1] && k.tespit[0] <= d && d <= k.tespit[1]);
      assert.equal(uyan.length, 1, `S${String(s)} O${String(o)} D${String(d)}`);
    }
    const ap = (s: number, o: number, d: number) => eylemOnceligi(VARSAYILAN_AP_KURALLARI, s, o, d);
    assert.deepEqual([ap(9, 4, 1), ap(9, 2, 5), ap(9, 2, 2), ap(8, 4, 7), ap(8, 4, 5), ap(5, 8, 2), ap(5, 6, 1), ap(3, 8, 7), ap(3, 6, 10), ap(10, 1, 10), ap(1, 10, 10)],
      ['orta', 'orta', 'dusuk', 'yuksek', 'orta', 'orta', 'dusuk', 'orta', 'dusuk', 'dusuk', 'dusuk']);
  });
  test('PS-2 yapı: işlevin öğesi aynı operasyonda; zincirin nedeni olan öğe başka operasyona taşınamaz; zincirin öğesi yapıda olmalı', () => {
    const ogeler = [{ sira: 1, opNo: 10 }, { sira: 2, opNo: 20 }];
    const islev = (ek = {}) => ({ sira: 1, opNo: 10, isOgesiSira: 1, balonNo: null, ...ek });
    assert.equal(pfmeaYapiReddi(ogeler, [islev()], new Set(), []), null);
    assert.equal(pfmeaYapiReddi(ogeler, [islev({ isOgesiSira: 2 })], new Set(), [])?.alan, 'islevler');
    assert.equal(pfmeaYapiReddi([...ogeler, { sira: 1, opNo: 30 }], [], new Set(), [])?.alan, 'isOgeleri');
    assert.equal(pfmeaYapiReddi(ogeler, [islev({ balonNo: 4 })], new Set([3]), [])?.alan, 'islevler');
    assert.equal(pfmeaYapiReddi(ogeler, [], new Set(), [{ opNo: 10, nedenIsOgesiSira: 2 }])?.alan, 'isOgeleri');
    assert.equal(pfmeaYapiReddi(ogeler, [], new Set(), [{ opNo: null, nedenIsOgesiSira: 2 }]), null);
    assert.equal(zincirOgeReddi([{ opNo: 10, nedenIsOgesiSira: 1 }], ogeler), null);
    assert.equal(zincirOgeReddi([{ opNo: 10, nedenIsOgesiSira: 2 }], ogeler)?.alan, 'satirlar');
    assert.equal(zincirOgeReddi([{ opNo: 10, nedenIsOgesiSira: 9 }], ogeler)?.alan, 'satirlar');
  });
  test('PN-1 pano özeti: Yüksek AP aksiyonları kapanana kadar açık (gerekçeli aksiyonsuz zincir açık değil); açık aksiyon aksiyon başına; puanı eksik zincir önceliksiz sayılır', () => {
    const z = (s: number | null, aksiyon = 0, acik = 0, gerekce = false, geciken = 0) => ({ siddet: s, olasilik: 4, tespitPuani: 5, aksiyon, acik, geciken, gerekce });
    assert.deepEqual(pfmeaPanoOzeti(kurallar, [z(9), z(9, 2, 1), z(9, 1, 0), z(5, 2, 2, false, 1), z(null), z(9, 0, 0, true)]),
      { zincir: 6, yuksek: 4, orta: 0, dusuk: 1, yuksekAcik: 2, oncelikYok: 1, acikAksiyon: 3, gecikenAksiyon: 1 }, 'gerekçeli aksiyonsuz Yüksek açık sayılmaz');
    assert.deepEqual(pfmeaPanoOzeti([], [z(9)]), { zincir: 1, yuksek: 0, orta: 0, dusuk: 0, yuksekAcik: 0, oncelikYok: 1, acikAksiyon: 0, gecikenAksiyon: 0 });
  });
});

async function zincir(modul: string): Promise<OrnekVeriTanimi[]> {
  const hepsi = new Map((await modulOrnekVerileriniKesfet()).map((t) => [t.modul, t]));
  const secilen = new Map<string, OrnekVeriTanimi>();
  const ekle = (ad: string): void => {
    const t = hepsi.get(ad);
    if (!t || secilen.has(ad)) return;
    secilen.set(ad, t);
    t.gerekir.forEach(ekle);
  };
  ekle(modul);
  return [...secilen.values()];
}

describe('PFMEA (gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonId = 0;
  let parca = 0;
  let opNo = 0;
  const cerez: Record<string, string> = {};
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  async function istek<T = unknown>(kim: string | null, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap<T>> {
    const c = await app.inject({
      method: yontem, url: `/api${yol}`,
      headers: { ...(kim === null ? {} : { cookie: cerez[kim] ?? '' }), ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) },
      ...(govde === undefined ? {} : { payload: govde as object }),
    });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  async function tamam<T>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<T> {
    const c = await istek<T>(kim, yontem, yol, govde);
    assert.equal(c.durum, 200, `${yontem} ${yol}: ${JSON.stringify(c.govde)}`);
    return c.govde;
  }
  async function giris(ad: string): Promise<void> {
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    cerez[ad] = String(c.headers['set-cookie']).split(';')[0] ?? '';
  }
  async function kisi(ad: string, rolKodu: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    await o().vt.tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      const k = await rolAta(db, yonId, id, rol!.id);
      for (const r of k.roller) if (r.id !== rol!.id) await rolAl(db, yonId, id, r.id);
    });
    await giris(ad);
  }
  async function belgeAc(ad: string): Promise<number> {
    const icerik = Buffer.from(`%PDF-1.4\n% ${ad}\n%%EOF\n`), ozet = createHash('sha256').update(icerik).digest('hex');
    await tamam('yonetici', 'POST', `/dosyalar/${ozet}/parca`, { sira: 0, toplam: 1, veri: icerik.toString('base64') });
    const b = await tamam<{ id: number; surum: number; revizyonlar: { id: number }[] }>('yonetici', 'POST', '/cizimler', { ad, tur: 'teknik-resim', ozet, dosyaAdi: `${ad}.pdf` });
    await tamam('yonetici', 'POST', `/cizimler/${b.id}/revizyonlar/${b.revizyonlar[0]?.id}/yayinla`, { surum: b.surum });
    return b.id;
  }
  const oku = async (kim: string): Promise<PfmeaCevabi> => pfmeaCevabi.parse(await tamam(kim, 'GET', `/proses/pfmea?malzemeNo=${String(parca)}`));
  const yol = (): string => `/proses/pfmea/${String(parca)}/kaydet`;
  const aksiyon = (ek: Partial<PfmeaAksiyonu> = {}): PfmeaAksiyonu => ({
    tur: 'onleme', metin: 'ORN aksiyon', sorumlu: 'ORN Proses', sorumluKisiId: null, gorevId: null, sonGun: null, durum: 'acik', tamamlanma: null, kanit: null, ...ek,
  });
  // Zinciri olmayan her operasyona gerekçe yazılmış yayın gövdesi.
  const yayinGovdesi = async (surum: number) => {
    const rota = await o().vt.tx((db) => yururlukteOperasyonlar(db, [parca]));
    const dolu = new Set((await oku('yonetici')).pfmea!.satirlar.map((s) => s.opNo));
    return { surum, bosOperasyonlar: rota.filter((x) => !dolu.has(x.opNo)).map((x) => ({ opNo: x.opNo, gerekce: 'ORN zincir gerekmez' })) };
  };
  const satir = (ek: Partial<PfmeaSatirGirdisi> = {}): PfmeaSatirGirdisi => ({
    zincirNo: null, opNo, islev: 'Çap işleme', hataTuru: 'Çap büyük', etki: 'Montaj olmaz', siddet: 9, neden: 'Takım aşınması', olasilik: 4, onleme: 'Takım ömrü',
    tespit: 'Ölçüm', tespitPuani: 5, balonNo: 1, nedenIsOgesiSira: null, aksiyonlar: [], sonraSiddet: null, sonraOlasilik: null, sonraTespit: null, gerekce: null, ...ek,
  });

  before(async () => {
    ortam = await testVeritabaniKur('proses_pfmea');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yonId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    const yukle = await ornekVeriYukle(ortam.vt, await zincir('uretim-emirleri'), { ortam: 'test', bildir: () => undefined });
    assert.equal(yukle.durum, 'yuklendi');
    await giris('yonetici');
    await kisi('proses', 'proses_muhendisi');
    await kisi('kalite', 'kalite');
    await kisi('mudur', 'uretim_muduru');
    await kisi('planlama', 'planlama_proje');
    await kisi('operator', 'operator');
    parca = (await ortam.vt.tx((db) => ornekMalzemeNo(db, 'flans')))!;
    opNo = (await ortam.vt.tx((db) => yururlukteOperasyonlar(db, [parca])))[0]!.kayitliOpNo;
    const resim = (await tamam<{ resim: { id: number } }>('yonetici', 'POST', '/kalite-merkezi/studyo/resimler/al', { malzemeNo: parca, merkezBelgeId: await belgeAc('ORN PFMEA resmi') })).resim.id;
    for (const no of [1, 2]) {
      await ortam.sahip.sorgu('INSERT INTO kalite_merkezi_balon (resim_id, no, nominal, alt, ust, guncelleyen_id) VALUES ($1, $2, $3, $4, $5, $6)',
        [resim, no, `Ø${String(no)}0`, '9.9', '10.1', yonId]);
    }
    const b1 = (await ortam.sahip.tek<{ id: number }>('SELECT id FROM kalite_merkezi_balon WHERE resim_id = $1 AND no = 1', [resim]))!.id;
    await ortam.sahip.sorgu("INSERT INTO kalite_merkezi_karakteristik (balon_id, sinif, guncelleyen_id) VALUES ($1, 'CC', $2)", [b1, yonId]);
    // 4207: Excel sınıfları (KK, IC) da PFMEA balon listesinde okunur; sözlesme daralırsa PF-3 kırılır.
    const b2 = (await ortam.sahip.tek<{ id: number }>('SELECT id FROM kalite_merkezi_balon WHERE resim_id = $1 AND no = 2', [resim]))!.id;
    await ortam.sahip.sorgu("INSERT INTO kalite_merkezi_karakteristik (balon_id, sinif, guncelleyen_id) VALUES ($1, 'KK', $2)", [b2, yonId]);
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('PF-3 başlatılmamış PFMEA null; balonlar sınıfıyla; okuyan rol okur, operatör 403, oturumsuz 401', async () => {
    const d = await oku('planlama');
    assert.equal(d.pfmea, null);
    assert.deepEqual([d.apVarsayilan, d.apKurallari.length], [true, 100], 'ayar boşken el kitabı varsayılanı (3923 a)');
    assert.deepEqual(d.balonlar.map((b) => [b.no, b.sinif]), [[1, 'CC'], [2, 'KK']]);
    assert.equal((await istek('operator', 'GET', `/proses/pfmea?malzemeNo=${String(parca)}`)).durum, 403);
    assert.equal((await istek(null, 'GET', `/proses/pfmea?malzemeNo=${String(parca)}`)).durum, 401);
    assert.equal((await istek('yonetici', 'GET', '/proses/pfmea?malzemeNo=999999')).durum, 404);
  });

  test('PF-4 yetki: planlama ve operatör yazamaz (403); proses mühendisi başlatır, kalite ve üretim müdürü sürümle yazar; ikinci başlatma 409', async () => {
    assert.equal((await istek('planlama', 'POST', yol(), { surum: null, satirlar: [] })).durum, 403);
    assert.equal((await istek('operator', 'POST', yol(), { surum: null, satirlar: [] })).durum, 403);
    const b = await tamam<{ surum: number }>('proses', 'POST', yol(), { surum: null, satirlar: [satir()] });
    assert.equal(b.surum, 1);
    assert.equal((await istek('mudur', 'POST', yol(), { surum: null, satirlar: [] })).durum, 409, 'kayıt varken başlatma');
    const k = await tamam<{ surum: number }>('kalite', 'POST', yol(), { surum: 1, satirlar: [satir(), satir({ hataTuru: 'Çapak', balonNo: null, opNo: null })] });
    assert.equal(k.surum, 2);
    assert.equal((await istek('mudur', 'POST', yol(), { surum: 1, satirlar: [] })).durum, 409, 'eski sürüm');
    const d = await oku('planlama');
    assert.deepEqual([d.pfmea?.surum, d.pfmea?.guncelleyen, d.pfmea?.satirlar.map((x) => [x.sira, x.hataTuru, x.opNo, x.balonNo, x.oncelik])],
      [2, 'Deneme kalite', [[1, 'Çap büyük', opNo, 1, 'yuksek'], [2, 'Çapak', null, null, 'yuksek']]]);
    const m = await tamam<{ surum: number }>('mudur', 'POST', yol(), { surum: 2, satirlar: [satir({ aksiyonlar: [aksiyon({ metin: 'Takım ömrü sayacı', sonGun: '2026-12-15' })] })] });
    assert.equal(m.surum, 3);
    const s = (await oku('proses')).pfmea!.satirlar;
    assert.deepEqual(s.map((x) => x.aksiyonlar.map((a) => [a.tur, a.metin, a.sorumlu, a.sonGun, a.durum])), [[['onleme', 'Takım ömrü sayacı', 'ORN Proses', '2026-12-15', 'acik']]]);
    assert.equal((await tamam<{ surum: number }>('mudur', 'POST', yol(), { surum: 3, satirlar: [] })).surum, 4);
    const bos = (await oku('proses')).pfmea!;
    assert.deepEqual([bos.surum, bos.satirlar], [4, []], 'boş liste eski satırları siler');
  });

  test('PF-5 kurallar: olmayan balon 400, olmayan operasyon 409, açık aksiyonda tamamlanma 400, puan dışı 400, olmayan parça 404', async () => {
    const surum = (await oku('yonetici')).pfmea!.surum;
    assert.equal((await istek('yonetici', 'POST', yol(), { surum, satirlar: [satir({ balonNo: 9 })] })).durum, 400);
    assert.equal((await istek('yonetici', 'POST', yol(), { surum, satirlar: [satir({ opNo: 9990 })] })).durum, 409);
    assert.equal((await istek('yonetici', 'POST', yol(), { surum, satirlar: [satir({ aksiyonlar: [aksiyon({ tamamlanma: '2026-12-01' })] })] })).durum, 400);
    // Eski biçim (tek aksiyon alanı, aksiyon listesi yok) 400 alır: liste bütün yazıldığından var olan aksiyonları sessizce silemez.
    const { aksiyonlar: _a, sonraSiddet: _s, sonraOlasilik: _o, sonraTespit: _t, nedenIsOgesiSira: _n, ...eski } = satir();
    assert.equal((await istek('yonetici', 'POST', yol(), { surum, satirlar: [{ ...eski, aksiyon: 'ORN', aksiyonSorumlu: null, aksiyonSonGun: null, aksiyonKapandi: false }] })).durum, 400);
    const { aksiyonlar: _yalniz, ...listesiz } = satir();
    assert.equal((await istek('yonetici', 'POST', yol(), { surum, satirlar: [listesiz] })).durum, 400, 'aksiyon listesi zorunlu, varsayılanı yok');
    assert.equal((await istek('yonetici', 'POST', yol(), { surum, satirlar: [satir({ siddet: 11 })] })).durum, 400);
    assert.equal((await istek('yonetici', 'POST', yol(), { surum, satirlar: [satir({ hataTuru: '  ' })] })).durum, 400);
    assert.equal((await istek('yonetici', 'POST', '/proses/pfmea/999999/kaydet', { surum: null, satirlar: [] })).durum, 404);
    assert.equal((await oku('yonetici')).pfmea!.surum, surum, 'reddedilen yazım sürümü artırmaz');
  });

  test('PF-6 AP tablosu yalnız yöneticide; yazılınca öncelik satırlarda hesaplanır, ters aralık 400', async () => {
    const kurallar = [kural([9, 10], [1, 10], [1, 10], 'yuksek'), kural([1, 10], [1, 10], [1, 10], 'dusuk')];
    for (const kim of ['proses', 'kalite', 'mudur']) assert.equal((await istek(kim, 'POST', '/proses/pfmea-ap/kaydet', { kurallar })).durum, 403, kim);
    assert.equal((await istek('yonetici', 'POST', '/proses/pfmea-ap/kaydet', { kurallar: [kural([6, 5], [1, 10], [1, 10], 'orta')] })).durum, 400);
    const c = await tamam<{ kurallar: PfmeaApKurali[] }>('yonetici', 'POST', '/proses/pfmea-ap/kaydet', { kurallar });
    assert.deepEqual(c.kurallar, kurallar);
    const surum = (await oku('yonetici')).pfmea!.surum;
    await tamam('proses', 'POST', yol(), { surum, satirlar: [satir(), satir({ siddet: 3 }), satir({ olasilik: null })] });
    assert.deepEqual((await oku('planlama')).pfmea!.satirlar.map((x) => x.oncelik), ['yuksek', 'dusuk', null]);
    await tamam('yonetici', 'POST', '/proses/pfmea-ap/kaydet', { kurallar: [] });
    const v = await oku('planlama');
    assert.deepEqual([v.apVarsayilan, v.pfmea!.satirlar.map((x) => x.oncelik)], [true, ['yuksek', 'dusuk', null]], 'tablo boşsa varsayılan; puan eksikse öncelik yok');
  });
  test('PN-2 pano: PFMEA ve NC kaydı olan parça özetle gelir, varsayılan AP bildirilir; okuyan rol okur, operatör 403', async () => {
    const pano = async (kim: string) => prosesPanoCevabi.parse(await tamam(kim, 'GET', '/proses/pano'));
    const surum = (await oku('yonetici')).pfmea!.surum;
    await tamam('proses', 'POST', yol(), { surum, satirlar: [satir(), satir({ aksiyonlar: [aksiyon({ durum: 'tamam' })] }), satir({ siddet: 3 })] });
    const bos = await pano('planlama');
    assert.equal(bos.apVarsayilan, true);
    const p0 = bos.satirlar.find((x) => x.malzeme.no === parca);
    assert.deepEqual([p0?.pfmea, p0?.nc], [{ zincir: 3, yuksek: 2, orta: 0, dusuk: 1, yuksekAcik: 1, oncelikYok: 0, acikAksiyon: 0, gecikenAksiyon: 0 }, null]);
    assert.notEqual(p0?.rotaRevizyonu, null, 'örnek parçanın yürürlükte rotası var');
    await tamam('yonetici', 'POST', '/proses/pfmea-ap/kaydet', { kurallar: [kural([9, 10], [1, 10], [1, 10], 'yuksek'), kural([1, 10], [1, 10], [1, 10], 'dusuk')] });
    const dolu = await pano('kalite');
    const p1 = dolu.satirlar.find((x) => x.malzeme.no === parca);
    assert.equal(dolu.apVarsayilan, false);
    assert.deepEqual(p1?.pfmea, { zincir: 3, yuksek: 2, orta: 0, dusuk: 1, yuksekAcik: 1, oncelikYok: 0, acikAksiyon: 0, gecikenAksiyon: 0 });
    const h = prosesPanoHalkalariCevabi.parse(await tamam('planlama', 'GET', '/proses/pano/halkalar')).parcalar.find((x) => x.malzemeNo === parca);
    const dosya = await tamam<{ halkalar: { anahtar: string; durum: string }[] }>('planlama', 'GET', `/proses/parca?malzemeNo=${String(parca)}`);
    assert.deepEqual(h?.halkalar.map((x) => [x.anahtar, x.durum]), dosya.halkalar.map((x) => [x.anahtar, x.durum]), 'parça dosyasıyla aynı halkalar');
    assert.equal((await istek('operator', 'GET', '/proses/pano/halkalar')).durum, 403);
    assert.equal((await istek('operator', 'GET', '/proses/pano')).durum, 403);
    assert.equal((await istek(null, 'GET', '/proses/pano')).durum, 401);
  });
  test('PF-8 adım 6: çok aksiyon sırasıyla döner; tamamlanınca sonraki puan ve öncelik; tamamlanmamış zincirde sonraki puan 400', async () => {
    const surum = (await oku('yonetici')).pfmea!.surum;
    const aks = [aksiyon({ metin: 'ORN fikstür', durum: 'tamam', tamamlanma: '2026-12-05', kanit: 'ORN ölçüm raporu' }), aksiyon({ tur: 'tespit', metin: 'ORN %100 ölçüm' })];
    assert.equal((await istek('proses', 'POST', yol(), { surum, satirlar: [satir({ aksiyonlar: [aksiyon()], sonraSiddet: 9, sonraOlasilik: 2, sonraTespit: 3 })] })).durum, 400);
    await tamam('proses', 'POST', yol(), { surum, satirlar: [satir({ aksiyonlar: aks, sonraSiddet: 9, sonraOlasilik: 1, sonraTespit: 1 }), satir({ hataTuru: 'ORN ikinci' })] });
    const [z1, z2] = (await oku('kalite')).pfmea!.satirlar;
    assert.deepEqual(z1?.aksiyonlar.map((a) => [a.tur, a.metin, a.durum, a.tamamlanma, a.kanit]),
      [['onleme', 'ORN fikstür', 'tamam', '2026-12-05', 'ORN ölçüm raporu'], ['tespit', 'ORN %100 ölçüm', 'acik', null, null]]);
    assert.deepEqual([z1?.oncelik, z1?.sonraOncelik, z2?.aksiyonlar, z2?.sonraOncelik], ['yuksek', 'yuksek', [], null]);
    const p = prosesPanoCevabi.parse(await tamam('planlama', 'GET', '/proses/pano')).satirlar.find((x) => x.malzeme.no === parca);
    assert.deepEqual([p?.pfmea?.yuksekAcik, p?.pfmea?.acikAksiyon], [2, 1], 'açık aksiyonlu ve aksiyonsuz Yüksek açık; açık aksiyon aksiyon başına');
  });
  test('PN-3 geciken aksiyon: son günü dün olan açık aksiyon sayılır; bugün olan, tarihsiz, tamam ve iptal sayılmaz (4967)', async () => {
    const surum = (await oku('yonetici')).pfmea!.surum;
    const [dun, bugun] = ['2026-12-09', '2026-12-10'];
    await tamam('proses', 'POST', yol(), { surum, satirlar: [
      satir({ aksiyonlar: [aksiyon({ sonGun: dun }), aksiyon({ sonGun: bugun }), aksiyon(), aksiyon({ sonGun: dun, durum: 'tamam' }), aksiyon({ sonGun: dun, durum: 'iptal' })] }),
      satir({ aksiyonlar: [aksiyon({ sonGun: dun })] }),
    ] });
    const p = prosesPanoCevabi.parse(await tamam('planlama', 'GET', '/proses/pano')).satirlar.find((x) => x.malzeme.no === parca);
    assert.deepEqual([p?.pfmea?.acikAksiyon, p?.pfmea?.gecikenAksiyon], [4, 3], 'pano tesisin gününe bakar: ikisi de geçmişte');
    const o = await ortam!.vt.tx((db) => pfmeaPanoSatirlari(db, bugun));
    assert.deepEqual(o.filter((x) => x.malzemeId === parca).map((x) => [x.acik, x.geciken]), [[3, 1], [1, 1]]);
  });
  test('PG-2 aksiyon kaydedilince yalnız sorumluya tek görev düşer; aynı kayıt ikinci görev açmaz, değişiklik ve kapanış göreve işler, silinen aksiyonun görevi iptal olur (4967)', async () => {
    interface Gorev { id: number; ad: string; planBitis: string; durum: string; surum: number; projeId: number | null; pfmeaMalzemeNo: number | null }
    const kisiNo = async (ad: string) => (await o().sahip.tek<{ id: number }>('SELECT id FROM kisi WHERE kullanici_adi = $1', [ad]))!.id;
    const [kalite, mudur] = [await kisiNo('kalite'), await kisiNo('mudur')];
    const gorevleri = async (kim: string) => (await tamam<{ gorevler: Gorev[] }>(kim, 'GET', '/projeler/gorevlerim/liste')).gorevler.filter((g) => g.pfmeaMalzemeNo === parca);
    const kaydet = async (aksiyonlar: PfmeaAksiyonu[]) => {
      await tamam('proses', 'POST', yol(), { surum: (await oku('proses')).pfmea!.surum, satirlar: [satir({ aksiyonlar })] });
      return (await oku('proses')).pfmea!.satirlar[0]!.aksiyonlar;
    };
    const girdi = ({ gorevDurumu: _, ...a }: PfmeaAksiyonKaydi): PfmeaAksiyonu => a;

    const [eski, gunsuz, gorevli] = await kaydet([
      aksiyon({ metin: 'ORN eski', sonGun: '2099-01-01' }), aksiyon({ metin: 'ORN günsüz', sorumluKisiId: kalite }),
      aksiyon({ metin: 'ORN fikstür', sorumlu: 'yanlış ad', sorumluKisiId: kalite, sonGun: '2099-01-10' }),
    ]);
    assert.deepEqual([eski, gunsuz].map((a) => [a?.gorevId, a?.gorevDurumu]), [[null, null], [null, null]], 'kişisi seçilmemiş ve son günü olmayan görev açmaz');
    assert.deepEqual([gorevli?.sorumlu, gorevli?.gorevDurumu], ['Deneme kalite', 'yapilacak'], 'ad kişi kaydından yazılır');
    const [g] = await gorevleri('kalite');
    assert.deepEqual([g?.id, g?.ad, g?.planBitis, g?.projeId], [gorevli!.gorevId, 'ORN fikstür', '2099-01-10', null]);
    assert.deepEqual([(await gorevleri('kalite')).length, (await gorevleri('proses')).length, (await gorevleri('mudur')).length], [1, 0, 0], 'görev yalnız sorumluda');
    assert.equal((await o().sahip.sorgu("SELECT 1 FROM bildirim_kaydi WHERE tur = 'projeler.gorev-atandi' AND kisi_id = $1", [kalite])).length, 1);

    const yine = await kaydet([girdi(gorevli!)]);
    assert.equal(yine[0]?.gorevId, gorevli!.gorevId);
    assert.equal((await gorevleri('kalite')).length, 1, 'aynı aksiyon ikinci görev açmaz');

    const devir = await kaydet([girdi({ ...yine[0]!, sorumluKisiId: mudur, sonGun: '2099-02-01', metin: 'ORN fikstür 2' })]);
    assert.deepEqual([(await gorevleri('kalite')).length, (await gorevleri('mudur')).map((x) => [x.id, x.ad, x.planBitis])], [0, [[g!.id, 'ORN fikstür 2', '2099-02-01']]]);

    await tamam('mudur', 'POST', `/projeler/gorevler/${String(g!.id)}/bitir`, { surum: (await gorevleri('mudur'))[0]!.surum });
    const bitti = (await oku('proses')).pfmea!.satirlar[0]!.aksiyonlar[0]!;
    assert.deepEqual([bitti.durum, bitti.gorevDurumu], ['acik', 'bitti'], 'görevin bitmesi aksiyonu kapatmaz');
    const yeniden = await kaydet([girdi({ ...devir[0]!, sorumluKisiId: kalite })]);
    assert.notEqual(yeniden[0]?.gorevId, g!.id, 'biten görev yerine yeni kişiye yeni görev');
    const kapali = await kaydet([girdi({ ...yeniden[0]!, durum: 'tamam', tamamlanma: '2026-12-05' })]);
    assert.deepEqual([kapali[0]?.gorevDurumu, (await gorevleri('kalite')).length], ['bitti', 0]);

    const [silinecek] = await kaydet([aksiyon({ metin: 'ORN silinecek', sorumluKisiId: kalite, sonGun: '2099-01-10' })]);
    await kaydet([]);
    assert.equal((await o().sahip.tek<{ durum: string }>('SELECT durum FROM projeler_gorev WHERE id = $1', [silinecek!.gorevId]))?.durum, 'iptal');
  });

  test('PG-4 sorumlu görevi bitirirken aksiyon başkasına verilirse biten görev eski kişide kalır, yeni kişiye yeni görev düşer (4967)', async () => {
    const kisiNo = async (ad: string) => (await o().sahip.tek<{ id: number }>('SELECT id FROM kisi WHERE kullanici_adi = $1', [ad]))!.id;
    const [kalite, mudur] = [await kisiNo('kalite'), await kisiNo('mudur')];
    const kaydet = async (ek: Partial<PfmeaAksiyonu>) => istek<{ surum: number }>('proses', 'POST', yol(), {
      surum: (await oku('proses')).pfmea!.surum, satirlar: [satir({ aksiyonlar: [aksiyon({ metin: 'ORN devir', sonGun: '2099-01-10', ...ek })] })],
    });
    const okunan = async () => (await oku('proses')).pfmea!.satirlar[0]!.aksiyonlar[0]!;
    assert.equal((await kaydet({ sorumluKisiId: kalite })).durum, 200);
    const ilk = (await okunan()).gorevId!;
    let bekleyen: ReturnType<typeof kaydet> | undefined;
    await o().sahip.tx(async (db) => {
      await db.sorgu("UPDATE projeler_gorev SET durum = 'bitti', gercek_baslangic = plan_baslangic, gercek_bitis = plan_baslangic, ilerleme = 100, surum = surum + 1 WHERE id = $1", [ilk]);
      const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
      let bitti = false;
      bekleyen = kaydet({ sorumluKisiId: mudur, gorevId: ilk });
      void bekleyen.finally(() => { bitti = true; });
      const bekliyor = async () => (await o().sahip.tek<{ n: number }>(
        'SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted AND $1 = ANY(pg_blocking_pids(pid))', [pid]))!.n > 0;
      while (!bitti && !await bekliyor()) await setTimeout(10);
    });
    assert.equal((await bekleyen!).durum, 200);
    const yeni = await okunan();
    assert.deepEqual([yeni.gorevId === ilk, yeni.gorevDurumu], [false, 'yapilacak']);
    assert.deepEqual(await o().sahip.sorgu('SELECT id, sorumlu_kisi_id, durum FROM projeler_gorev WHERE id = ANY($1) ORDER BY id', [[ilk, yeni.gorevId]]),
      [{ id: ilk, sorumlu_kisi_id: kalite, durum: 'bitti' }, { id: yeni.gorevId, sorumlu_kisi_id: mudur, durum: 'yapilacak' }]);
    await tamam('proses', 'POST', yol(), { surum: (await oku('proses')).pfmea!.surum, satirlar: [] });
  });

  test('PG-5 kişisi kaldırılan ve iptal edilen aksiyonun görevi kapanır; devirde eski kişinin bildirimi kapanır, yenisine gider; etkin olmayan kişiye verilmez; geri çevrilen görülür (4967)', async () => {
    const kisiNo = async (ad: string) => (await o().sahip.tek<{ id: number }>('SELECT id FROM kisi WHERE kullanici_adi = $1', [ad]))!.id;
    const [kalite, mudur] = [await kisiNo('kalite'), await kisiNo('mudur')];
    const kaydet = async (ek: Partial<PfmeaAksiyonu>) => istek<{ surum: number }>('proses', 'POST', yol(), {
      surum: (await oku('proses')).pfmea!.surum, satirlar: [satir({ aksiyonlar: [aksiyon({ metin: 'ORN kapanış', ...ek })] })],
    });
    const okunan = async () => (await oku('proses')).pfmea!.satirlar[0]!.aksiyonlar[0]!;
    const gorev = async (id: number) => (await o().sahip.tek<{ durum: string; surum: number; bas: string; bit: string }>(
      'SELECT durum, surum, plan_baslangic::text AS bas, plan_bitis::text AS bit FROM projeler_gorev WHERE id = $1', [id]))!;
    const acikBildirim = async () => (await o().sahip.sorgu<{ kisi_id: number }>(
      "SELECT kisi_id FROM bildirim_kaydi WHERE tur = 'projeler.gorev-atandi' AND kisi_id = ANY($1) AND okundu IS NULL ORDER BY kisi_id", [[kalite, mudur]])).map((x) => x.kisi_id);

    await o().sahip.sorgu('UPDATE bildirim_kaydi SET okundu = now() WHERE okundu IS NULL');
    // Kişi seçimi kaldırılır: görev iptal, bağ kalmaz.
    assert.equal((await kaydet({ sorumluKisiId: kalite, sonGun: '2099-01-10' })).durum, 200);
    const birakilan = (await okunan()).gorevId!;
    assert.deepEqual(await acikBildirim(), [kalite]);
    assert.equal((await kaydet({ sonGun: '2099-01-10', gorevId: birakilan })).durum, 200);
    assert.deepEqual([(await okunan()).gorevId, (await gorev(birakilan)).durum, await acikBildirim()], [null, 'iptal', []]);

    // Son günü geçmiş aksiyon da görev açar; devirde bildirim eski kişide kapanır, yeni kişide açılır.
    assert.equal((await kaydet({ sorumluKisiId: kalite, sonGun: '2026-12-01' })).durum, 200);
    const id = (await okunan()).gorevId!;
    assert.deepEqual([(await gorev(id)).bas, (await gorev(id)).bit], ['2026-12-01', '2026-12-01']);
    assert.equal((await kaydet({ sorumluKisiId: mudur, sonGun: '2026-11-20', gorevId: id })).durum, 200, 'son gün plan başlangıcının önüne alınabilir');
    assert.deepEqual([(await okunan()).gorevId, (await gorev(id)).bit, await acikBildirim()], [id, '2026-11-20', [mudur]]);

    // Var olan görev etkin olmayan kişiye geçmez; ret iz bırakmaz.
    await o().sahip.sorgu("UPDATE kisi SET aktif = false WHERE id = $1", [kalite]);
    try { assert.equal((await kaydet({ sorumluKisiId: kalite, sonGun: '2099-01-10', gorevId: id })).durum, 400); }
    finally { await o().sahip.sorgu("UPDATE kisi SET aktif = true WHERE id = $1", [kalite]); }
    assert.deepEqual(await acikBildirim(), [mudur]);

    // Geri çevrilen görev PFMEA'da görünür; aksiyon iptal edilince görev de iptal olur.
    await tamam('mudur', 'POST', `/projeler/gorevler/${String(id)}/geri-cevir`, { gerekce: 'ORN gerekçe', surum: (await gorev(id)).surum });
    assert.equal((await okunan()).gorevDurumu, 'geri-cevrildi');
    assert.equal((await kaydet({ metin: 'ORN düzeltme', sorumluKisiId: mudur, sonGun: '2026-11-20', gorevId: id })).durum, 200);
    assert.deepEqual([(await okunan()).gorevDurumu, await acikBildirim()], ['geri-cevrildi', []], 'metin düzeltmesi görevi geri çevirene yeniden vermez');
    assert.equal((await kaydet({ sorumluKisiId: mudur, sonGun: '2099-01-10', gorevId: id, durum: 'iptal' })).durum, 200);
    assert.deepEqual([(await gorev(id)).durum, await acikBildirim()], ['iptal', []]);
    await tamam('proses', 'POST', yol(), { surum: (await oku('proses')).pfmea!.surum, satirlar: [] });
  });

  test('PG-3 başka görevin bağı, yinelenen bağ, etkin olmayan kişi ve eski istemci reddedilir; kişi araması yalnız yazana ve sicilsiz (4967)', async () => {
    const kaydet = async (aksiyonlar: unknown[]) => istek<{ surum: number }>('proses', 'POST', yol(), { surum: (await oku('proses')).pfmea!.surum, satirlar: [satir({ aksiyonlar: aksiyonlar as PfmeaAksiyonu[] })] });
    const kalite = (await o().sahip.tek<{ id: number }>("SELECT id FROM kisi WHERE kullanici_adi = 'kalite'"))!.id;
    assert.equal((await kaydet([aksiyon({ gorevId: 999999 })])).durum, 400, 'bu PFMEA\'nın olmayan görev');
    const a = aksiyon({ sorumluKisiId: kalite, sonGun: '2099-01-10' });
    assert.equal((await kaydet([a])).durum, 200);
    const gorevId = (await oku('proses')).pfmea!.satirlar[0]!.aksiyonlar[0]!.gorevId;
    assert.equal((await kaydet([{ ...a, gorevId }, { ...a, gorevId }])).durum, 400, 'aynı görev iki satırda');
    assert.equal((await kaydet([aksiyon({ sorumluKisiId: 2147483647, sonGun: '2099-01-10' })])).durum, 400, 'olmayan kişi');
    const { gorevId: _g, sorumluKisiId: _k, ...eskiIstemci } = a;
    assert.equal((await kaydet([eskiIstemci])).durum, 400);
    assert.equal((await kaydet([])).durum, 200);
    const ara = await istek<{ sonuclar: { id: number; kod: string; ad: string }[] }>('proses', 'GET', '/proses/pfmea/kisi-ara?q=Deneme%20kalite');
    assert.deepEqual([ara.durum, ara.govde.sonuclar.map((k) => [k.id, k.kod, k.ad])], [200, [[kalite, '', 'Deneme kalite']]]);
    assert.equal((await istek('planlama', 'GET', '/proses/pfmea/kisi-ara?q=Deneme%20kalite')).durum, 403);
  });

  test('PF-7 adım 1-3: planlama PFMEA\'yı başlatabilir; yapı ve işlev sürümle yazılır; nedeni olan öğe silinemez (409); operatör yazamaz', async () => {
    const yeni = (await ortam!.vt.tx((db) => ornekMalzemeNo(db, 'mil')))!;
    const ops = await ortam!.vt.tx((db) => yururlukteOperasyonlar(db, [yeni]));
    const op = ops[0]!.kayitliOpNo;
    const y = (s: string) => `/proses/pfmea/${String(yeni)}/${s}`;
    const plan = { kapsam: 'ORN kapsam', baslangic: '2026-12-01', hedefTarih: '2026-12-20', ekip: [{ ad: 'ORN Proses', gorev: 'Lider' }, { ad: 'ORN Kalite', gorev: null }] };
    assert.equal((await istek('operator', 'POST', y('planlama'), { surum: null, ...plan })).durum, 403);
    assert.equal((await istek('proses', 'POST', y('yapi'), { surum: 1, isOgeleri: [], islevler: [] })).durum, 404, 'başlatılmamış PFMEA');
    assert.equal((await istek('proses', 'POST', y('planlama'), { surum: null, ...plan, hedefTarih: '2026-11-01' })).durum, 422);
    const b = await tamam<{ surum: number }>('proses', 'POST', y('planlama'), { surum: null, ...plan });
    const ogeler = [{ sira: 1, opNo: op, tur: 'makine', ad: 'ORN-T01' }, { sira: 2, opNo: op, tur: 'insan', ad: 'Operatör' }];
    const islevler = [{ sira: 1, opNo: op, isOgesiSira: null, metin: 'Çapı işle', balonNo: null }, { sira: 2, opNo: op, isOgesiSira: 1, metin: 'Devri sağla', balonNo: null }];
    const k = await tamam<{ surum: number }>('kalite', 'POST', y('yapi'), { surum: b.surum, isOgeleri: ogeler, islevler });
    assert.equal((await istek('mudur', 'POST', y('yapi'), { surum: b.surum, isOgeleri: [], islevler: [] })).durum, 409, 'eski sürüm');
    const d = pfmeaCevabi.parse(await tamam('planlama', 'GET', `/proses/pfmea?malzemeNo=${String(yeni)}`)).pfmea!;
    assert.deepEqual([d.kapsam, d.baslangic, d.hedefTarih, d.ekip, d.isOgeleri.map((o) => [o.sira, o.tur, o.ad]), d.islevler.map((i) => [i.isOgesiSira, i.metin])],
      ['ORN kapsam', '2026-12-01', '2026-12-20', plan.ekip, [[1, 'makine', 'ORN-T01'], [2, 'insan', 'Operatör']], [[null, 'Çapı işle'], [1, 'Devri sağla']]]);
    const zincirSurum = (await tamam<{ surum: number }>('proses', 'POST', y('kaydet'), {
      surum: k.surum, satirlar: [{ ...satir({ opNo: op, balonNo: null }), nedenIsOgesiSira: 1 }],
    })).surum;
    assert.equal((await istek('proses', 'POST', y('kaydet'), { surum: zincirSurum, satirlar: [{ ...satir({ opNo: op, balonNo: null }), nedenIsOgesiSira: 7 }] })).durum, 400);
    const sil = await istek<{ mesaj: string }>('proses', 'POST', y('yapi'), { surum: zincirSurum, isOgeleri: [ogeler[1]], islevler: [islevler[0]] });
    assert.equal(sil.durum, 409, JSON.stringify(sil.govde));
    const ad = await tamam<{ surum: number }>('proses', 'POST', y('yapi'), { surum: zincirSurum, isOgeleri: [{ ...ogeler[0], ad: 'ORN-T02' }], islevler: [] });
    const son = pfmeaCevabi.parse(await tamam('proses', 'GET', `/proses/pfmea?malzemeNo=${String(yeni)}`)).pfmea!;
    assert.deepEqual([son.surum, son.isOgeleri.map((o) => o.ad), son.satirlar[0]?.nedenIsOgesiSira], [ad.surum, ['ORN-T02'], 1], 'öğe adı değişir, zincir bağı kalır');
  });
  test('PF-9 adım 7: yayın kapısı (planlama, zincir, öncelik, Yüksek için iptal dışı aksiyon ya da gerekçe) 400; eski sürüm 409; aynı sürüm ikinci kez 409; revizyon donar ve değişmez', async () => {
    const kaliteNo = (await o().sahip.tek<{ id: number }>("SELECT id FROM kisi WHERE kullanici_adi = 'kalite'"))!.id;
    const yy = (): string => `/proses/pfmea/${String(parca)}/yayinla`;
    let surum = (await oku('yonetici')).pfmea!.surum;
    surum = (await tamam<{ surum: number }>('proses', 'POST', yol(), { surum, satirlar: [] })).surum;
    assert.equal((await istek('proses', 'POST', yy(), await yayinGovdesi(surum))).durum, 400, 'zincirsiz');
    surum = (await tamam<{ surum: number }>('proses', 'POST', yol(), { surum, satirlar: [satir(), satir({ siddet: null })] })).surum;
    const red = await istek<{ mesaj: string }>('proses', 'POST', yy(), await yayinGovdesi(surum));
    assert.equal(red.durum, 400);
    assert.match(JSON.stringify(red.govde), /gerekçesi/);
    assert.match(JSON.stringify(red.govde), /Önceliği hesaplanmamış/);
    surum = (await tamam<{ surum: number }>('proses', 'POST', yol(), { surum, satirlar: [satir({ gerekce: ' ' })] })).surum;
    assert.equal((await istek('proses', 'POST', yy(), await yayinGovdesi(surum))).durum, 400, 'boş gerekçe yok sayılır');
    surum = (await tamam<{ surum: number }>('proses', 'POST', yol(), { surum, satirlar: [satir({ aksiyonlar: [aksiyon({ durum: 'iptal' })] })] })).surum;
    assert.match(JSON.stringify((await istek('proses', 'POST', yy(), await yayinGovdesi(surum))).govde), /gerekçesi yok/, 'iptal aksiyon sayılmaz');
    const planlamaYolu = `/proses/pfmea/${String(parca)}/planlama`;
    const plan = { kapsam: 'ORN kapsam', baslangic: null, hedefTarih: null, ekip: [] };
    surum = (await tamam<{ surum: number }>('proses', 'POST', planlamaYolu, { surum, ...plan })).surum;
    surum = (await tamam<{ surum: number }>('proses', 'POST', yol(), { surum, satirlar: [satir({ aksiyonlar: [aksiyon()] })] })).surum;
    assert.match(JSON.stringify((await istek('proses', 'POST', yy(), await yayinGovdesi(surum))).govde), /kapsam ya da ekip/, 'ekipsiz planlama');
    surum = (await tamam<{ surum: number }>('proses', 'POST', planlamaYolu, { surum, ...plan, ekip: [{ ad: 'ORN Proses', gorev: null }] })).surum;
    surum = (await tamam<{ surum: number }>('proses', 'POST', yol(), {
      surum, satirlar: [satir({ gerekce: 'ORN mevcut kontrol yeterli' }), satir({ hataTuru: 'ORN çapak', siddet: 3 })],
    })).surum;
    for (const kim of ['operator', 'planlama']) assert.equal((await istek(kim, 'POST', yy(), await yayinGovdesi(surum))).durum, 403, kim);
    assert.equal((await istek('kalite', 'POST', yy(), await yayinGovdesi(surum - 1))).durum, 409, 'eski sürüm');
    assert.deepEqual(await tamam('kalite', 'POST', yy(), await yayinGovdesi(surum)), { revizyon: 1 });
    assert.equal((await istek('mudur', 'POST', yy(), await yayinGovdesi(surum))).durum, 409, 'aynı sürüm ikinci kez');
    const d = (await oku('planlama')).pfmea!;
    assert.deepEqual(d.yayinlar.map((y) => [y.revizyon, y.pfmeaSurum, y.yayinlayan]), [[1, surum, 'Deneme kalite']]);
    assert.deepEqual(d.satirlar.map((x) => x.gerekce), ['ORN mevcut kontrol yeterli', null]);
    const yeni = (await tamam<{ surum: number }>('proses', 'POST', yol(), { surum, satirlar: [satir({ hataTuru: 'ORN değişti', aksiyonlar: [aksiyon({ sorumluKisiId: kaliteNo, sonGun: '2099-01-10' })] })] })).surum;
    assert.deepEqual(await tamam('proses', 'POST', yy(), await yayinGovdesi(yeni)), { revizyon: 2 });
    const r2 = pfmeaYayinCevabi.parse(await tamam('planlama', 'GET', `/proses/pfmea/yayin?malzemeNo=${String(parca)}&revizyon=2`));
    assert.deepEqual(r2.icerik.pfmea.satirlar[0]?.aksiyonlar.map((a) => [a.sorumluKisiId, a.gorevId, a.gorevDurumu]), [[kaliteNo, null, null]], 'yayın görevi taşımaz (4967)');
    // 4967 öncesi yayında kişi ve görev alanları yoktur; yine açılır.
    await assert.rejects(o().vt.tx(async (db) => {
      const { sorumluKisiId: _k, gorevId: _g, gorevDurumu: _d, ...eskiAksiyon } = r2.icerik.pfmea.satirlar[0]!.aksiyonlar[0]!;
      const { bosOperasyonlar: _b, ...eskiIcerik } = r2.icerik;
      const eski = { ...eskiIcerik, pfmea: { ...r2.icerik.pfmea, satirlar: [{ ...r2.icerik.pfmea.satirlar[0], aksiyonlar: [eskiAksiyon] }] } };
      await db.sorgu('INSERT INTO proses_pfmea_yayin (malzeme_id, revizyon, pfmea_surum, yayinlayan_kisi_id, icerik) VALUES ($1, 90, 9999, $2, $3)', [parca, kaliteNo, JSON.stringify(eski)]);
      const a = (await pfmeaYayinGetir(db, parca, 90)).icerik.pfmea.satirlar[0]?.aksiyonlar[0];
      assert.deepEqual([a?.metin, a?.sorumluKisiId, a?.gorevId], [eskiAksiyon.metin, null, null]);
      assert.deepEqual([(await pfmeaYayinGetir(db, parca, 90)).icerik.bosOperasyonlar, (await pfmeaGetir(db, parca)).pfmea?.bosOperasyonlar], [[], []], 'gerekçe öncesi yayın');
      throw new Error('geri al');
    }), /geri al/);
    const r1 = pfmeaYayinCevabi.parse(await tamam('planlama', 'GET', `/proses/pfmea/yayin?malzemeNo=${String(parca)}&revizyon=1`));
    assert.deepEqual([r1.revizyon, r1.pfmeaSurum, r1.malzeme.no, r1.icerik.pfmea.surum, r1.icerik.pfmea.satirlar.map((x) => [x.hataTuru, x.gerekce, x.oncelik])],
      [1, surum, parca, surum, [['Çap büyük', 'ORN mevcut kontrol yeterli', 'yuksek'], ['ORN çapak', null, 'dusuk']]], 'sonraki kayıt revizyonu değiştirmez');
    assert.deepEqual([r1.icerik.bicim, r1.icerik.balonlar.map((b) => b.no)], [1, [1, 2]]);
    assert.ok(r1.icerik.operasyonlar.some((x) => x.opNo === opNo));
    assert.equal((await istek('planlama', 'GET', `/proses/pfmea/yayin?malzemeNo=${String(parca)}&revizyon=9`)).durum, 404);
    assert.equal((await istek('operator', 'GET', `/proses/pfmea/yayin?malzemeNo=${String(parca)}&revizyon=1`)).durum, 403);
    await assert.rejects(o().vt.tx((db) => db.sorgu("UPDATE proses_pfmea_yayin SET icerik = '{}'::jsonb")), 'yayın defteri değişmez');
    await assert.rejects(o().vt.tx((db) => db.sorgu('DELETE FROM proses_pfmea_yayin')), 'yayın defteri silinmez');
  });
  test('PF-12 zinciri olmayan operasyon gerekçesiz yayınlanmaz; gerekçe revizyonda donar ve sonraki yayına önerilir (4967 PR-1)', async () => {
    const yy = `/proses/pfmea/${String(parca)}/yayinla`;
    const rota = await o().vt.tx((db) => yururlukteOperasyonlar(db, [parca]));
    const bos = rota.filter((x) => x.opNo !== opNo);
    assert.ok(bos.length >= 2, 'örnek parçada en az üç operasyon');
    const p = (await oku('proses')).pfmea!;
    const surum = (await tamam<{ surum: number }>('proses', 'POST', yol(), { surum: p.surum, satirlar: [satir({ gerekce: 'ORN mevcut kontrol yeterli' })] })).surum;
    const liste = bos.map((x, i) => ({ opNo: x.opNo, gerekce: `ORN neden ${String(i)}` }));
    const dene = (bosOperasyonlar: unknown) => istek('proses', 'POST', yy, { surum, bosOperasyonlar });
    const red = await dene([]);
    assert.equal(red.durum, 400);
    for (const x of bos) assert.match(JSON.stringify(red.govde), new RegExp(`OP ${String(x.opNo)}\\b`));
    const eksik = await dene(liste.slice(1));
    assert.equal(eksik.durum, 400);
    assert.match(JSON.stringify(eksik.govde), new RegExp(`OP ${String(bos[0]!.opNo)}\\b`));
    assert.doesNotMatch(JSON.stringify(eksik.govde), new RegExp(`OP ${String(bos[1]!.opNo)}\\b`));
    assert.equal((await dene(liste.map((x) => ({ ...x, gerekce: '  ' })))).durum, 400, 'boşluk gerekçe değildir');
    assert.equal((await dene(liste.map((x) => ({ ...x, gerekce: 'x'.repeat(301) })))).durum, 400, '300 harf sınırı');
    assert.equal((await dene([...liste, { opNo, gerekce: 'ORN' }])).durum, 400, 'zinciri olan operasyona gerekçe');
    assert.equal((await dene([...liste, liste[0]])).durum, 400, 'yinelenen operasyon');
    assert.equal((await dene(undefined)).durum, 400, 'alanı göndermeyen eski istemci');
    assert.deepEqual((await oku('proses')).pfmea!.yayinlar, p.yayinlar, 'reddedilen yayın kayıt bırakmaz');
    const { revizyon } = await tamam<{ revizyon: number }>('proses', 'POST', yy, { surum, bosOperasyonlar: liste });
    const y = pfmeaYayinCevabi.parse(await tamam('planlama', 'GET', `/proses/pfmea/yayin?malzemeNo=${String(parca)}&revizyon=${String(revizyon)}`));
    assert.deepEqual(y.icerik.bosOperasyonlar, bos.map((x, i) => ({ opNo: x.opNo, gerekce: `ORN neden ${String(i)}`, ad: x.ad, operasyonId: x.operasyonId })));
    const sonra = (await oku('proses')).pfmea!;
    assert.deepEqual([sonra.yayinlar[0]?.revizyon, sonra.bosOperasyonlar], [revizyon, liste]);
  });
  test('PF-10 zincir no (3966): yeni zincir sayaçtan numara alır, düzenlemede korunur, silinen numara yeniden verilmez; verilmemiş ya da yinelenen numara 400, alanı göndermeyen eski istemci 400; kontrol planı kaynağı numarayla ve yalnız son yayından', async () => {
    const ilk = (await oku('proses')).pfmea!;
    const z = async (satirlar: unknown[]) => (await istek<{ surum: number }>('proses', 'POST', yol(), { surum: (await oku('proses')).pfmea!.surum, satirlar }));
    assert.equal((await z([satir({ hataTuru: 'ORN A' }), satir({ hataTuru: 'ORN B' })])).durum, 200);
    const [a, b] = (await oku('proses')).pfmea!.satirlar;
    assert.ok(a && b && b.zincirNo === a.zincirNo + 1, 'yeni zincirler sırayla numaralanır');
    assert.ok(a.zincirNo > Math.max(0, ...ilk.satirlar.map((x) => x.zincirNo)), 'silinmiş zincirlerin numarası yeniden verilmez');
    assert.equal((await z([satir({ hataTuru: 'ORN B düzeltildi', zincirNo: b.zincirNo }), satir({ hataTuru: 'ORN C' })])).durum, 200);
    const s = (await oku('proses')).pfmea!.satirlar;
    assert.deepEqual(s.map((x) => [x.sira, x.hataTuru, x.zincirNo]), [[1, 'ORN B düzeltildi', b.zincirNo], [2, 'ORN C', b.zincirNo + 1]], 'sıra kayar, numara kalır');
    assert.equal((await z([satir({ zincirNo: b.zincirNo + 5 })])).durum, 400, 'verilmemiş numara');
    assert.equal((await z([satir({ zincirNo: b.zincirNo }), satir({ zincirNo: b.zincirNo })])).durum, 400, 'yinelenen numara');
    const { zincirNo: _z, ...eski } = satir();
    assert.equal((await z([eski])).durum, 400, 'zincir numarası göndermeyen eski istemci');
    const once = await o().vt.tx((db) => pfmeaKontrolKaynagi(db, parca));
    assert.ok(once !== null && !once.zincirler.some((x) => x.hataTuru === 'ORN C'), 'kontrol planına taslak verilmez, son yayın verilir');
    const gerekceli = s.map((x) => satir({ hataTuru: x.hataTuru, zincirNo: x.zincirNo, gerekce: 'ORN gerekçe' }));
    const yeni = (await tamam<{ surum: number }>('proses', 'POST', yol(), { surum: (await oku('proses')).pfmea!.surum, satirlar: gerekceli })).surum;
    const { revizyon } = await tamam<{ revizyon: number }>('proses', 'POST', `/proses/pfmea/${String(parca)}/yayinla`, await yayinGovdesi(yeni));
    const kaynak = await o().vt.tx((db) => pfmeaKontrolKaynagi(db, parca));
    assert.deepEqual([kaynak?.yayinliRevizyon, kaynak?.surum], [revizyon, yeni]);
    assert.deepEqual(kaynak?.zincirler.map((x) => [x.zincirNo, x.hataTuru, x.balonNo, x.oncelik]),
      [[b.zincirNo, 'ORN B düzeltildi', 1, 'yuksek'], [b.zincirNo + 1, 'ORN C', 1, 'yuksek']]);
    const km = await tamam<{ bagli: boolean; pfmea: { zincirler: { zincirNo: number }[] } | null }>('yonetici', 'GET', `/kalite-merkezi/studyo/parcalar/${String(parca)}/pfmea`);
    assert.deepEqual([km.bagli, km.pfmea?.zincirler.map((x) => x.zincirNo)], [true, [b.zincirNo, b.zincirNo + 1]], 'kablolama: kontrol planı yayınlı zincirleri okur');
    assert.equal(await o().vt.tx((db) => pfmeaKontrolKaynagi(db, 2147483000)), null, 'PFMEA olmayan parça');
  });
  test('PF-11 3998-3: yayın ECO kapısına sorulur (false 400, yayın yok); geçince yeni revizyon; yayın listesi dışarıdan yeni önce', async () => {
    const once = await o().vt.tx((db) => parcaninPfmeaYayinlari(db, parca));
    const p = (await oku('proses')).pfmea!;
    const surum = (await tamam<{ surum: number }>('proses', 'POST', yol(), {
      surum: p.surum, satirlar: p.satirlar.map((x) => satir({ hataTuru: x.hataTuru, zincirNo: x.zincirNo, gerekce: 'ORN gerekçe' })),
    })).surum;
    const yy = `/proses/pfmea/${String(parca)}/yayinla`;
    const sorulan: ProsesEcoKapisiGirdisi[] = [];
    let geri = prosesEcoKapisiKaydet(async (_db, g) => { sorulan.push(g); return false; });
    try {
      assert.equal((await istek('proses', 'POST', yy, await yayinGovdesi(surum))).durum, 400);
    } finally { geri(); }
    assert.deepEqual(await o().vt.tx((db) => parcaninPfmeaYayinlari(db, parca)), once, 'reddedilen yayın kayıt bırakmaz');
    geri = prosesEcoKapisiKaydet(async (_db, g) => { sorulan.push(g); return true; });
    try {
      const { revizyon } = await tamam<{ revizyon: number }>('proses', 'POST', yy, await yayinGovdesi(surum));
      const beklenen = (once[0]?.revizyon ?? 0) + 1;
      assert.equal(revizyon, beklenen);
      assert.deepEqual(sorulan.map((g) => [g.tur, g.malzemeId, g.revizyonId, g.surum, g.ilk]),
        [['pfmea', parca, beklenen, surum, once.length === 0], ['pfmea', parca, beklenen, surum, once.length === 0]]);
      const sonra = await o().vt.tx((db) => parcaninPfmeaYayinlari(db, parca));
      assert.deepEqual(sonra.map((x) => x.revizyon), [beklenen, ...once.map((x) => x.revizyon)]);
      assert.equal(sonra[0]?.pfmeaSurum, surum);
    } finally { geri(); }
  });

  // Yürürlükteki rotadan (ya da verilen revizyondan) yeni revizyon açar, adımları değiştirip yürürlüğe alır.
  async function rotaYururluge(degistir: (a: AdimGirdisi[]) => AdimGirdisi[], hedefRotaId?: number): Promise<void> {
    const u = await tamam<UrunRevizyonlariCevabi>('yonetici', 'GET', `/rota/urunler/${String(parca)}`);
    const standart = u.rotalar.find((r) => r.standart)!.id;
    const kaynak = u.revizyonlar.find((r) => r.rotaId === standart && r.durum === 'yururlukte')!.id;
    const t = await tamam<{ id: number; surum: number }>('yonetici', 'POST', `/rota/urunler/${String(parca)}/taslak-ac`, { kaynak: { tur: 'revizyon', revizyonId: kaynak }, rotaId: hedefRotaId ?? standart });
    const adimlar = (await tamam<RevizyonAyrintisi>('yonetici', 'GET', `/rota/revizyonlar/${String(t.id)}`)).adimlar.map((a): AdimGirdisi => ({
      opNo: a.opNo, operasyonTipiId: a.operasyonTipi.id, ad: a.ad, kaynak: a.kaynak === null ? null : a.kaynak.id === null ? { tur: 'fason', id: null } : { tur: a.kaynak.tur, id: a.kaynak.id },
      ayarSuresiDk: a.ayarSuresiDk === null ? null : Number(a.ayarSuresiDk), birimSureDk: a.birimSureDk === null ? null : Number(a.birimSureDk), terminGun: a.terminGun,
      bagimlilik: a.bagimlilik, devirAdedi: a.devirAdedi, firePayiYuzde: Number(a.firePayiYuzde), makineKullanimi: a.makineKullanimi, enKucukParca: a.enKucukParca, yenidenAyar: a.yenidenAyar,
      adaylar: [], bilesenler: a.bilesenler.map((b) => ({ malzemeId: b.malzeme.id, miktar: Number(b.miktar), fireYuzde: Number(b.fireYuzde) })), yanUrunler: [],
    }));
    let k = await tamam<{ surum: number }>('yonetici', 'POST', `/rota/revizyonlar/${String(t.id)}/kaydet`, { surum: t.surum, aciklama: null, adimlar: degistir(adimlar) });
    k = await tamam('yonetici', 'POST', `/rota/revizyonlar/${String(t.id)}/onaya-gonder`, { surum: k.surum });
    await tamam('yonetici', 'POST', `/rota/revizyonlar/${String(t.id)}/onayla`, { surum: k.surum, yururlugeAl: true });
  }
  test('PF-13 yayın kapısı ekranın gösterdiği Standart rotaya bakar: yürürlükteki alternatif rotanın fazla adımına gerekçe istenmez (4967 PR-1)', async () => {
    const urun = await tamam<UrunRevizyonlariCevabi>('yonetici', 'POST', `/rota/urunler/${String(parca)}/rotalar`, { emirTuru: 'fai' });
    await rotaYururluge((a) => [...a, { ...a.at(-1)!, opNo: null, ad: 'ORN ek adım', bilesenler: [] }], urun.rotalar.find((r) => r.emirTurleri.includes('fai'))!.id);
    const dosya = await tamam<{ operasyonlar: { opNo: number }[] }>('proses', 'GET', `/proses/parca?malzemeNo=${String(parca)}`);
    const hepsi = await o().vt.tx((db) => yururlukteOperasyonlar(db, [parca]));
    assert.equal(hepsi.length, 2 * dosya.operasyonlar.length + 1, 'iki rota yürürlükte');
    const p = (await oku('proses')).pfmea!;
    const surum = (await tamam<{ surum: number }>('proses', 'POST', yol(), { surum: p.surum, satirlar: [satir({ gerekce: 'ORN gerekçe' })] })).surum;
    const bosOperasyonlar = dosya.operasyonlar.filter((x) => x.opNo !== opNo).map((x) => ({ opNo: x.opNo, gerekce: 'ORN zincir gerekmez' }));
    await tamam('proses', 'POST', `/proses/pfmea/${String(parca)}/yayinla`, { surum, bosOperasyonlar });
    assert.deepEqual((await oku('proses')).pfmea!.bosOperasyonlar, bosOperasyonlar, 'öneri de her operasyonda bir kez');
  });
});
