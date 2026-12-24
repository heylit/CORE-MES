import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { emirleriCevir, type EmirKaydi } from './kurallar.ts';
import { statuAdimi, surecAnahtari, surectekiMalzeme, type SurecRevizyonu, type TasinanGirdi } from './surec-kurallar.ts';

// 4967 RT-1: süreçteki malzeme hesabı. Zincirin gerçek kayıtlarla denenmesi stok/statulu-karsilastirma.test.ts'tedir. Veriler uydurmadır.
type IsEmri = EmirKaydi['isEmirleri'][number];
const ie = (opNo: number, durum: IsEmri['durum'], ek: Partial<IsEmri> = {}): IsEmri => ({
  sira: opNo / 10, opNo, durum, saglamAdet: null, canliAdet: null, ad: `Adım ${String(opNo)}`, operasyonTipiId: 1, istasyonId: null, ayarSuresiDk: null, birimSureDk: null, ...ek,
});
const emir = (isEmirleri: IsEmri[], ek: Partial<EmirKaydi> = {}): EmirKaydi => ({
  id: 1, emirNo: 'ORN-1', malzemeNo: 11, adet: 10, baslangic: null, teslim: null, oncelik: 3, aciklama: null, kaynakRotaRevizyonId: 5, durum: 'basladi', emirTuru: 'seri',
  acilma: '2030-01-01T00:00:00Z', bitis: null, ustEmirId: null, bolunmeSira: null, birlestigiEmirId: null, birlesmeOpNo: null, surum: 1, isEmirleri, ...ek,
});
type Adim = SurecRevizyonu['adimlar'][number];
const adim = (opNo: number, ek: Partial<Adim> = {}): Adim => ({ opNo, bagimlilik: 'bekleyen', dal: null, ciktiMalzemeId: null, ...ek });
const revizyon = (adimlar: Adim[], ek: Partial<SurecRevizyonu> = {}): SurecRevizyonu => ({ id: 5, malzemeId: 11, durum: 'yururlukte', adimlar, ...ek });
const hesapla = (kayitlar: EmirKaydi[], rota: SurecRevizyonu, adimAdetleri: Record<string, number> = {}, tasinanlar: ReadonlyMap<number, TasinanGirdi> = new Map()) =>
  surectekiMalzeme({ kayitlar, tasinanlar, orders: emirleriCevir(kayitlar).orders, revizyonlar: [rota], adimAdetleri });
const emirleri = (s: ReturnType<typeof hesapla>) => s.satirlar.map((x) => [x.opNo, x.miktar, ...x.emirler.map((e) => `${e.no}: ${String(e.miktar)}`)]);
const ozet = (s: ReturnType<typeof hesapla>) => s.satirlar.map((x) => [x.opNo, x.miktar]);

describe('4967 süreçteki malzeme', () => {
  test('biten adımın çıktısı sonraki adımın işleyeceği adettir, sonrakinin sağlam sayacı kadarı tüketilir; son adımın çıktısı sayılmaz', () => {
    const e = emir([ie(10, 'tamam', { saglamAdet: 9 }), ie(20, 'calisiyor', { canliAdet: 4 }), ie(30, 'calisiyor', { canliAdet: 1 })]);
    const s = hesapla([e], revizyon([adim(10), adim(20), adim(30)]), { 'ORN-1|20': 9 });
    assert.deepEqual(emirleri(s), [[10, 5, 'ORN-1: 5'], [20, 3, 'ORN-1: 3']]);
    // Çeviren, stok gibi üretimi ve tüketimi ayrı yuvarlar.
    assert.deepEqual(s.satirlar[0]?.emirler[0], { id: 1, no: 'ORN-1', miktar: 5, uretilen: [9], tuketilen: [4], tasinan: { malzemeNo: 11, miktar: '1' }, kok: { id: 1, emirSayisi: 1 } });
    assert.equal(s.bilinmeyen.size, 0);
  });

  test('bağımsız adım önceki çıktıyı tüketmez, sonraki bağımlı adım tüketir', () => {
    const e = emir([ie(10, 'tamam', { saglamAdet: 10 }), ie(20, 'calisiyor', { canliAdet: 7 }), ie(30, 'calisiyor', { canliAdet: 3 }), ie(40, 'bekliyor')]);
    assert.deepEqual(ozet(hesapla([e], revizyon([adim(10), adim(20, { bagimlilik: 'bagimsiz' }), adim(30), adim(40)]))), [[10, 7], [20, 4], [30, 3]]);
  });

  test('süren adımın hurdası, reddi ve karar bekleyeni önceki adımdan düşer; karar bekleyen kendi adımında durur, red durmaz', () => {
    const e = emir([ie(10, 'tamam', { saglamAdet: 10 }), ie(20, 'calisiyor', { canliAdet: 3, canliDiger: { hurda: 2, kararBekliyor: 1, red: 1 } }), ie(30, 'bekliyor')]);
    const s = hesapla([e], revizyon([adim(10), adim(20), adim(30)]));
    assert.deepEqual(emirleri(s), [[10, 3, 'ORN-1: 3'], [20, 4, 'ORN-1: 4']]);
    assert.deepEqual(s.satirlar[0]?.emirler[0]?.tuketilen, [5, 2], 'hurda ayrı yuvarlanır');
  });

  test('başlamış adımda sayım yoksa sıfırdır; sonraki adım fazla saydıysa negatif satır çıkmaz', () => {
    assert.deepEqual(ozet(hesapla([emir([ie(10, 'calisiyor'), ie(20, 'bekliyor')])], revizyon([adim(10), adim(20)]))), []);
    assert.deepEqual(ozet(hesapla([emir([ie(10, 'calisiyor', { canliAdet: 2 }), ie(20, 'calisiyor', { canliAdet: 5 }), ie(30, 'bekliyor')])], revizyon([adim(10), adim(20), adim(30)]))), [[20, 5]]);
  });

  test('taslak, biten ve iptal emir sayılmaz; aynı ürün ve OP iki emirde tek satırda toplanır', () => {
    const adimlar = () => [ie(10, 'tamam', { saglamAdet: 10 }), ie(20, 'bekliyor')];
    const kapali = (['taslak', 'bitti', 'iptal'] as const).map((durum, i) => emir(adimlar(), { id: 10 + i, emirNo: `ORN-K${String(i)}`, durum }));
    const s = hesapla([emir(adimlar()), emir(adimlar(), { id: 2, emirNo: 'ORN-2', adet: 4 }), ...kapali], revizyon([adim(10), adim(20)]));
    assert.deepEqual(emirleri(s), [[10, 14, 'ORN-1: 10', 'ORN-2: 4']]);
  });

  test('partilere dağıtılmış üst kaydın adedi sayılmaz', () => {
    assert.deepEqual(ozet(hesapla([emir([ie(10, 'tamam', { saglamAdet: 10 }), ie(20, 'bekliyor')], { ustKayit: true })], revizyon([adim(10), adim(20)]))), []);
  });

  test('dal adımının ve çok katmanlı emirde başlamış alt parçanın miktarı bilinmez; başlamamış alt parça işaretlenmez', () => {
    const dalli = hesapla([emir([ie(10, 'tamam', { saglamAdet: 10 }), ie(20, 'bekliyor')])], revizyon([adim(10, { dal: 'A' as unknown as Adim['dal'] }), adim(20)]));
    assert.deepEqual([dalli.satirlar, [...dalli.bilinmeyen]], [[], [[surecAnahtari(11, 10), 'dal']]]);
    const dugum = (ad: string, malzemeNo: number, kaynakOpNo: number) => ({ dugum: { ad, malzemeNo, kaynakOpNo } });
    const katli = hesapla([emir([
      ie(10, 'tamam', dugum('0.1', 21, 10)), ie(20, 'bekliyor', dugum('0.1', 21, 20)), ie(30, 'bekliyor', dugum('0', 11, 10)),
    ])], revizyon([adim(10)]));
    assert.deepEqual([...katli.bilinmeyen], [[surecAnahtari(21, 10), 'alt-parca']]);
  });

  test('alt parçalı emrin kök adımında bekleyen de bilinmez', () => {
    const kok = { dugum: { ad: '0', malzemeNo: 11, kaynakOpNo: 10 } };
    const s = hesapla([emir([ie(10, 'tamam', { saglamAdet: 10, ...kok }), ie(20, 'bekliyor', kok)])], revizyon([adim(10), adim(20)]));
    assert.deepEqual([s.satirlar, [...s.bilinmeyen]], [[], [[surecAnahtari(11, 10), 'alt-parca']]]);
  });

  test('taşınan malzeme emrin ilk girdisidir; çıktı kartı yazan adımın parçası statüsüz stoktur, sonraki adımlarda taşınan o karttır', () => {
    const e = emir([ie(10, 'tamam', { saglamAdet: 10 }), ie(20, 'calisiyor', { canliAdet: 6 }), ie(30, 'calisiyor', { canliAdet: 2 }), ie(40, 'bekliyor')]);
    const s = hesapla([e], revizyon([adim(10), adim(20, { ciktiMalzemeId: 31 }), adim(30), adim(40)]), {}, new Map([[1, { malzemeNo: 12, miktar: '5' }]]));
    assert.deepEqual(s.satirlar.map((x) => [x.opNo, x.miktar, x.emirler[0]?.tasinan]), [
      [10, 4, { malzemeNo: 12, miktar: '5' }], [30, 2, { malzemeNo: 31, miktar: '1' }],
    ]);
  });

  test('revizyonu okunamayan emir hesaba girmez, sıfır da yazılmaz', () => {
    assert.deepEqual(hesapla([emir([ie(10, 'tamam'), ie(20, 'bekliyor')], { kaynakRotaRevizyonId: 99 })], revizyon([adim(10), adim(20)])).satirlar, []);
  });
});

describe('4967 statünün rota adımı', () => {
  const r = [revizyon([adim(10)]), revizyon([adim(20)], { id: 6, durum: 'iptal' })];
  test('kaynak adım ürün ve OP numarasıdır; iptal revizyondaki, olmayan ya da biçimi tanınmayan adım eşleşmez', () => {
    assert.deepEqual(statuAdimi(r, '11-o10'), { malzemeNo: 11, opNo: 10 });
    for (const x of ['11-o20', '11-o30', '12-o10', '11-10', 'elle']) assert.equal(statuAdimi(r, x), null, x);
  });
});
