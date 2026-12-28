import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { disFirmaIsleri, kullanilabilirGirdi, raftaKalanRedler, yerindeKalan } from './kurallar.ts';

describe('4707 Türkiye haritasında dışarıdaki işler', () => {
  const bos = { stok: [], adimlar: [], gidisler: [], sevkGunu: () => null, tedarikci: () => true };
  const adim = (ek: object = {}) => ({ uretimEmriId: 1, firmaId: 5, opNo: 20, adim: 'Kaplama', gonderilen: 9, donen: 0, hurda: 0, termin: '2026-12-20', gecikme: 2, ...ek });
  const stok = (ek: object = {}) => ({ firmaId: 5, yer: 'fason' as const, malzemeId: 7, miktar: '9', uretimEmriId: 1 as number | null, netler: [] as { uretimEmriId: number; net: string }[], ...ek });
  const ozet = (g: Partial<Parameters<typeof disFirmaIsleri>[0]>) => (disFirmaIsleri({ ...bos, ...g }).get(5) ?? []).map((i) => [i.yer, i.uretimEmriId, i.miktar]);

  test('emirlerin neti bakiyeyi aşarsa kırpılır, artan emirsiz yazılır: toplam hep bakiyedir', () => {
    assert.deepEqual(ozet({ stok: [stok({ miktar: '10', uretimEmriId: null, netler: [{ uretimEmriId: 1, net: '6' }, { uretimEmriId: 2, net: '9' }] })] }), [['firmada', 1, '6'], ['firmada', 2, '4']]);
    assert.deepEqual(ozet({ stok: [stok({ miktar: '10.5', uretimEmriId: null, netler: [{ uretimEmriId: 1, net: '4' }] })] }), [['firmada', 1, '4'], ['firmada', null, '6.5']]);
  });
  test('aynı emir ve kartın partileri toplanır; yolda ve firmada ayrı satırdır', () => {
    assert.deepEqual(ozet({ stok: [stok({ miktar: '3' }), stok({ miktar: '2' }), stok({ yer: 'yolda', miktar: '4' })] }), [['firmada', 1, '5'], ['yolda', 1, '4']]);
  });
  test('üretimdeki adet miktarı değiştirmez; adım yalnız tekse yazılır, birden çoksa en erken termin ve en büyük gecikme kalır', () => {
    const [tek] = disFirmaIsleri({ ...bos, stok: [stok({ miktar: '4' })], adimlar: [adim({ gonderilen: 40 })] }).get(5)!;
    assert.deepEqual([tek?.miktar, tek?.opNo, tek?.adim, tek?.tarih, tek?.gecikme], ['4', 20, 'Kaplama', '2026-12-20', 2]);
    const [iki] = disFirmaIsleri({ ...bos, stok: [stok()], adimlar: [adim(), adim({ opNo: 40, termin: '2026-12-18', gecikme: 4 })] }).get(5)!;
    assert.deepEqual([iki?.opNo, iki?.adim, iki?.tarih, iki?.gecikme], [null, null, '2026-12-18', 4]);
    const [donmus] = disFirmaIsleri({ ...bos, stok: [stok()], adimlar: [adim({ donen: 8, hurda: 1 }), adim({ opNo: 40, firmaId: 6 })] }).get(5)!;
    assert.deepEqual([donmus?.opNo, donmus?.gecikme], [null, null], 'hepsi dönmüş ya da başka firmanın adımı yazılmaz');
  });
  test('yoldaki parça: fason adımı ya da tedarikçi ise fason, değilse müşteri sevki ve işin günü', () => {
    const tur = (g: Partial<Parameters<typeof disFirmaIsleri>[0]>) => disFirmaIsleri({ ...bos, stok: [stok({ yer: 'yolda' })], sevkGunu: () => '2026-12-23', ...g }).get(5)!.map((i) => [i.tur, i.tarih]);
    assert.deepEqual(tur({ tedarikci: () => false }), [['sevkiyat', '2026-12-23']]);
    assert.deepEqual(tur({ tedarikci: () => false, adimlar: [adim()] }), [['fason', '2026-12-20']]);
    assert.deepEqual(tur({}), [['fason', null]]);
  });
  test('gidecek parça ayrı satırdır, gecikme taşımaz; sıfır ya da firmasız gidiş yazılmaz', () => {
    const g = (ek: object) => ({ uretimEmriId: 1, firmaId: 5, malzemeNo: 7, opNo: 20, gidecek: 3, ...ek });
    const l = disFirmaIsleri({ ...bos, adimlar: [adim()], gidisler: [g({}), g({ gidecek: 0 }), g({ firmaId: null })] });
    assert.deepEqual([...l].map(([f, i]) => [f, i.map((x) => [x.yer, x.miktar, x.adim, x.gecikme])]), [[5, [['gidecek', '3', 'Kaplama', null]]]]);
  });
});

describe('4826: raftaKalanRedler', () => {
  const an = (dk: number) => new Date(Date.UTC(2026, 0, 1, 8, dk)).toISOString();
  const red = (kayitId: number, miktar: bigint, dk: number, emirler: number[] = [1]) => ({ kayitId, miktar, zaman: an(dk), emirler });
  const cikan = (miktar: bigint, dk: number, emirId: number | null = 1) => ({ miktar, zaman: an(dk), emirId });
  const kalan = (kayitlar: ReturnType<typeof red>[], cikanlar: ReturnType<typeof cikan>[]) => [...raftaKalanRedler(kayitlar, cikanlar)];
  test('çıkış karardan sonra ve kaydın emirlerinden birine yazılmışsa düşer; redden fazlası düşmez', () => {
    assert.deepEqual(kalan([red(1, 2n, 10)], [cikan(1n, 5), cikan(1n, 20, 2), cikan(1n, 20, null)]), [[1, 2n]]);
    assert.deepEqual(kalan([red(1, 2n, 10, [1, 2])], [cikan(1n, 20, 2)]), [[1, 1n]]);
    assert.deepEqual(kalan([red(1, 2n, 10)], [cikan(5n, 20)]), [[1, 0n]]);
  });
  test('iki kayıtta aradaki çıkış yalnız ilkini karşılar; bir çıkış iki kez düşmez', () => {
    assert.deepEqual(kalan([red(2, 2n, 30), red(1, 2n, 10)], [cikan(3n, 20)]), [[1, 0n], [2, 2n]]);
    assert.deepEqual(kalan([red(1, 2n, 10), red(2, 2n, 10)], [cikan(3n, 20)]), [[1, 0n], [2, 1n]]);
  });
  test('geri dönen parça en son düşülene döner, kaydın miktarını aşmaz', () => {
    assert.deepEqual(kalan([red(1, 2n, 10), red(2, 2n, 10)], [cikan(3n, 20), cikan(-2n, 30)]), [[1, 1n], [2, 2n]]);
    assert.deepEqual(kalan([red(1, 2n, 10)], [cikan(1n, 20), cikan(-5n, 30)]), [[1, 2n]]);
  });
});

test('4852: işlenmiş parçadan ileri giden düşer, eksiye inmez; kullanılabilir girdi hatalıyı, işlenmişi ve önceki adımdan geçeni aşmaz', () => {
  assert.deepEqual([yerindeKalan(5n, 0n), yerindeKalan(5n, 4n), yerindeKalan(5n, 6n)], [5n, 1n, 0n]);
  const girdi = (istasyonda: bigint, hatali: bigint, islenmis: bigint, enCok: bigint | null = null) => kullanilabilirGirdi({ istasyonda, hatali, islenmis, enCok });
  assert.deepEqual([girdi(7n, 0n, 5n), girdi(7n, 2n, 5n), girdi(7n, 2n, 6n), girdi(7n, 0n, 0n)], [2n, 0n, 0n, 7n]);
  assert.deepEqual([girdi(7n, 0n, 3n, 2n), girdi(7n, 0n, 3n, 9n), girdi(7n, 0n, 3n, 0n), girdi(7n, 0n, 3n, -1n)], [2n, 4n, 0n, 0n]);
});
