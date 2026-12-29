import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { LOT_SAYACI_IS_SINIRI } from '#paylasilan/sozlesme/stok.ts';
import type { AileAdimi, AileEmri, AileKarari } from '../uretim-emirleri/disari.ts';
import { aciklamaBasligi, type BitenAile, kolluEmirler, lotsuzNedeni, lotsuzOzeti, sayac, satirOzetleri, urunHesabi, urunOzetleri } from './lot-sayaclari-kurallar.ts';
import type { LotsuzIs, SayacSatiri } from './sorgular.ts';

const HAREKET: LotsuzIs = { kokId: 1, adet: 1, tur: 'transfer', eksiOnayli: false, kaynakStatuId: null, hedefStatuId: null, istasyondan: false, elle: false, aciklama: null };
const EMIR: AileEmri = { id: 1, kokId: 1, ustId: null, bolunmeSira: null, no: 'ORN-1', malzemeNo: 5, durum: 'bitti', bitis: null, parcaKolu: false };
const adim = (opNo: number, saglam: number, ek: Partial<AileAdimi> = {}): AileAdimi => ({ id: opNo, emirId: 1, opNo, sira: opNo, tur: 'rota', kontrolDisi: false, altParca: false, sinirli: false, saglam, hurda: 0, sayimlar: 1, onculler: null, ...ek });
const aile = (adimlar: AileAdimi[], ek: Partial<BitenAile> = {}): BitenAile => ({ kokId: 1, emirler: [EMIR], adimlar, hatalilar: [], hareketler: [], kararlar: [], malzemeli: new Set([10]), stoklanir: true, giren: '9', sartli: '0', ...ek });
const kisa = (d: BitenAile) => { const h = urunHesabi(d); return [h.engel, Number(h.urunFarki) / 1000, Number(h.kalan) / 1000, h.sartli]; };
const karar = (isEmriId: number, adet: number, k: string | null): AileKarari => ({ id: isEmriId * 100 + adet, isEmriId, adet, karar: k, hedefEmirId: 1 });

describe('5522 lot takibi sayaçlarının kuralları', () => {
  test('ilk lotsuz hareketin nedeni', () => {
    const neden = (x: Partial<LotsuzIs>) => lotsuzNedeni({ ...HAREKET, ...x });
    assert.deepEqual([
      neden({}), neden({ istasyondan: true }), neden({ kaynakStatuId: 3, hedefStatuId: 3, istasyondan: true }), neden({ hedefStatuId: 3, aciklama: 'Üretim sayımı · emir ORN-1 · OP 10' }), neden({ tur: 'cikis', aciklama: 'Hurda sayımı · emir ORN-1' }),
      neden({ tur: 'cikis', elle: true }), neden({ eksiOnayli: true, hedefStatuId: 3, aciklama: 'Üretim sayımı · emir ORN-1 · OP 10' }), neden({ hedefStatuId: 3 }), neden({ tur: 'giris' }),
    ], ['hammadde', 'oteki', 'islenmis', 'kartsiz-sayim', 'kartsiz-sayim', 'elle', 'eksiden', 'oteki', 'oteki']);
  });
  test('tanınmayan açıklama gösterilmez: elle yazılmış ad ekrana çıkmaz', () => {
    assert.deepEqual(['Kalite kararından sonra · L1', 'Kalite kararı · L1', 'Teslim T-12 · alınmadan', 'Teslimat Örnek Kişi', 'Örnek Firma için', null, 'Akıştan düzeltildi: neden'].map(aciklamaBasligi),
      ['Kalite kararından sonra', 'Kalite kararı', 'Teslim', 'Başka açıklama', 'Başka açıklama', 'Açıklaması yok', 'Akıştan düzeltildi']);
  });
  test('neden başına iş ve hareket; öteki onda biri geçince uyarır, numaralar yirmide kesilir', () => {
    const is = (kokId: number, ek: Partial<LotsuzIs> = {}): LotsuzIs => ({ ...HAREKET, kokId, adet: 2, ...ek });
    const nolar = new Map([[1, 'ORN-1']]), oteki = { tur: 'giris', aciklama: 'Numune dönüşü · onay' };
    const on = lotsuzOzeti([...Array.from({ length: 9 }, (_, i) => is(i + 1)), is(10, oteki)], nolar);
    assert.deepEqual([on.sayi, on.is, on.nedenler, on.otekiler, on.otekiCok], [20, 10, [{ neden: 'hammadde', is: 9, hareket: 18 }, { neden: 'oteki', is: 1, hareket: 2 }], [{ baslik: 'Numune dönüşü', is: 1 }], false]);
    assert.equal(lotsuzOzeti([...Array.from({ length: 8 }, (_, i) => is(i + 1)), is(10, oteki)], nolar).otekiCok, true);
    assert.deepEqual([on.isler[0], on.isler[1]], [{ emirId: 1, emirNo: 'ORN-1' }, { emirId: 2, emirNo: '2' }]);
    const cok = sayac(Array.from({ length: 30 }, (_, i) => i % 25), nolar);
    assert.deepEqual([cok.sayi, cok.is, cok.isler.length], [25, 25, LOT_SAYACI_IS_SINIRI]);
  });
  test('kolu olan iş: iptal edilen kol ve hatalı parçanın kolu sayılmaz', () => {
    const e = (id: number, ustId: number | null, durum = 'planli') => ({ id, ustId, durum });
    assert.deepEqual([...kolluEmirler([e(1, null), e(2, 1), e(3, null), e(4, 3, 'iptal'), e(5, null), e(6, 5)], [{ hedefEmirId: 6 }])], [1]);
  });
  test('stok satırları: üst işin lotu, biten ürün hariç; iki işe bağlanan lotsuz satır bir kez sayılır', () => {
    const s = (id: number, ek: Partial<SayacSatiri>): SayacSatiri => ({ id, kokId: 1, malzemeId: 7, konumId: 1, statuId: null, eksi: false, kalite: 'serbest', lotEmriId: 1, lotlu: true, kayitli: false, ilkGiris: '2026-01-02T00:00:00Z', ...ek });
    const o = satirOzetleri([s(1, {}), s(2, { statuId: 3 }), s(3, { malzemeId: 5 }), s(4, { lotEmriId: 2, konumId: 2 }), s(5, { kalite: 'red', lotlu: false, lotEmriId: null, konumId: 3 }), s(5, { kokId: 9, kalite: 'red', lotlu: false, lotEmriId: null, konumId: 3 }), s(6, { kalite: 'red', kayitli: true, lotEmriId: 2, konumId: 4 })],
      new Set([1]), new Map([[1, 5]]), new Map());
    assert.deepEqual([o.ustLot.sayi, o.ustLot.hammadde, o.ustLot.islenmis, o.tutansiz.sayi, o.tutansiz.is, o.tutansiz.lotsuz, o.eksi, o.yanYana.sayi], [2, 1, 1, 1, 2, 1, { sayi: 0, is: 0, isler: [], enEski: null }, 0]);
  });
  test('ürün hesabı: fark, sayılmadan kalan, karar bekleyen ve hurda', () => {
    assert.deepEqual(kisa(aile([adim(10, 9), adim(20, 9), adim(30, 9)])), [null, 0, 0, null]);
    assert.deepEqual(kisa(aile([adim(10, 9), adim(20, 7), adim(30, 7)], { giren: '7' })), [null, 0, 2, null]);
    assert.deepEqual(kisa(aile([adim(10, 9), adim(20, 7, { hurda: 2 }), adim(30, 7)], { giren: '8' })), [null, 1, 0, null]);
    assert.deepEqual(kisa(aile([adim(10, 7), adim(20, 7), adim(30, 7)], { giren: '7', kararlar: [karar(10, 2, null)] })), [null, 0, 0, null]);
    assert.deepEqual(kisa(aile([adim(10, 9), adim(20, 7), adim(30, 7)], { giren: '7', kararlar: [karar(20, 2, null)] })), [null, 0, 0, null]);
    // Malzemesi ikinci operasyonda giren ve ilk operasyonu fasonda sayılan iş aynı hesaptır.
    assert.deepEqual(kisa(aile([adim(10, 9), adim(20, 9), adim(30, 9)], { malzemeli: new Set([20]) })), [null, 0, 0, null]);
  });
  test('hesaplanamayan iş nedeniyle; iki son operasyonu ve sayılmayan kartı olan da', () => {
    const A = [adim(10, 9), adim(30, 9)];
    assert.deepEqual([
      aile(A, { emirler: [{ ...EMIR, malzemeNo: null }] }), aile([adim(10, 9, { altParca: true })]), aile(A, { emirler: [EMIR, { ...EMIR, id: 2, ustId: 1, parcaKolu: true }] }), aile([adim(10, 9, { sinirli: true })]),
      aile(A, { hareketler: [{ fasonRed: true }] }), aile(A, { stoklanir: false }), aile([]), aile([adim(10, 9, { onculler: [] }), adim(20, 9, { onculler: [10] }), adim(30, 9, { onculler: [10] })]),
    ].map((d) => urunHesabi(d).engel), ['malzemesiz', 'alt-parca', 'carpanli', 'sinirli-sayim', 'fason-red', 'stoklanmaz', 'adim-yok', 'son-adim-belirsiz']);
    // İki başlangıç bir montajda birleşir: ürün farkı hesaplanır, giren parça tek sayı olmadığı için kalan hesaplanmaz.
    assert.deepEqual(kisa(aile([adim(10, 9, { onculler: [] }), adim(20, 9, { onculler: [] }), adim(30, 7, { onculler: [10, 20] })])), [null, 2, 0, null]);
  });
  test('şartlı: eksik, fazla, sonradan düşmüş olabilen ve malzemesiz operasyonda verilen karar', () => {
    const A = [adim(10, 9), adim(20, 9), adim(30, 9)], s = (d: Partial<BitenAile>, adimlar = A) => urunHesabi(aile(adimlar, d)).sartli;
    const iki = [karar(20, 2, 'sartli_kabul')];
    assert.deepEqual([s({ kararlar: iki, sartli: '2' }), s({ kararlar: iki }), s({ kararlar: iki, sartli: '8' }), s({ sartli: '1' })], [null, 'eksik', 'fazla', 'fazla']);
    assert.equal(s({ kararlar: iki, sartli: '1' }, [adim(10, 9), adim(20, 9), adim(30, 8, { hurda: 1 })]), 'dusmus');
    // Aynı iki parça iki operasyonda da şartlı kabul edilmiş olabilir.
    const ikiKez = [karar(10, 2, 'sartli_kabul'), karar(20, 2, 'sartli_kabul')];
    assert.deepEqual([s({ kararlar: ikiKez, sartli: '2' }), s({ kararlar: ikiKez, sartli: '4' }), s({ kararlar: ikiKez, sartli: '1' })], [null, null, 'eksik']);
    const once = { kararlar: [karar(10, 2, 'sartli_kabul')], malzemeli: new Set([20]) };
    assert.deepEqual([s(once), s({ ...once, sartli: '2' })], ['malzemesiz', null]);
  });
  test('özet: aynı işin iki farkı tek iştir; şartlının belirsizi ve kalan toplama girmez', () => {
    const h = (kokId: number, x: Partial<ReturnType<typeof urunHesabi>>) => ({ kokId, engel: null, urunFarki: 0n, kalan: 0n, sartli: null, ...x });
    const o = urunOzetleri([h(1, { urunFarki: -1000n, sartli: 'eksik' }), h(2, { urunFarki: 1000n }), h(3, { kalan: 2000n, sartli: 'fazla' }), h(4, { sartli: 'malzemesiz' }), h(5, { engel: 'carpanli', urunFarki: 5n })], new Map());
    assert.deepEqual([o.biten, o.tutmayan.sayi, o.tutmayan.eksik, o.tutmayan.fazla, o.tutmayan.sartliEksik, o.kalan.sayi, o.kalan.is, o.belirsiz.sayi, o.hesaplanamayan.nedenler], [5, 2, 1, 1, 1, 2, 1, 2, [{ neden: 'carpanli', is: 1 }]]);
  });
});
