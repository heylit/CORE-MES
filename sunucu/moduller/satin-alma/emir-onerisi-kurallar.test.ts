import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { bekleyenPaylari, emirOnerisi, planinIlkGunu, type AcikAlim, type OneriGirdisi } from './emir-onerisi-kurallar.ts';

const A = 1; const B = 2; const ANA = 9; const HAM = 100;
const ihtiyac = (emirId: number, alinacak: number, ek: Partial<{ gereken: number; verilen: number; stoktan: number; malzemeNo: number }> = {}, hesaplandi = true) =>
  ({ emirId, hesaplandi, kalemler: [{ malzemeNo: HAM, gereken: alinacak, verilen: 0, stoktan: 0, alinacak, ...ek }] });
const alim = (emirId: number | null, miktar: number, ek: Partial<AcikAlim> = {}): AcikAlim => ({ tur: 'siparis', no: 'ORN-1', kartNo: HAM, istenenKartNo: HAM, birim: 'kg', emirId, miktar, ...ek });
const oneri = (g: Partial<OneriGirdisi>) => emirOnerisi({
  emirId: B, ihtiyaclar: [], alimlar: [], birimler: new Map([[HAM, 'kg']]), ustKayitlar: new Map(), acikEmirler: new Set([A, B, ANA]), ikameler: [], ...g,
});
const miktar = (g: Partial<OneriGirdisi>) => oneri(g).malzemeler[0]?.miktar;

describe('emir önerisi kuralları (5442)', () => {
  test('1, 3: bu emre açık alım düşer; siparişe dönen de talepteki de; açık numarasıyla gelir', () => {
    const g = { ihtiyaclar: [ihtiyac(B, 60, { gereken: 120, verilen: 20, stoktan: 40 })], alimlar: [alim(B, 30, { tur: 'talep', no: 'ORN-T' })] };
    assert.deepEqual(oneri(g).malzemeler, [{
      malzemeNo: HAM, miktar: 30, gereken: 120, verilen: 20, stoktan: 40, acik: [{ tur: 'talep', no: 'ORN-T', miktar: 30 }], baskaEmir: 0, anaIs: 0, bagsiz: 0, baskaBirim: [],
    }]);
    assert.equal(miktar({ ...g, alimlar: [] }), 60);
    assert.equal(miktar({ ...g, alimlar: [alim(B, 90)] }), 0, 'eksiye düşmez');
    assert.equal(miktar({ ihtiyaclar: [ihtiyac(A, 50), ihtiyac(B, 60)], alimlar: [alim(B, 60)] }), 0, 'başka emrin eksiği bu emrin alımını yeniden istetmez');
  });
  test('4, 5: bağsız ve başka birimli alım düşülmez, ayrı yazar', () => {
    const m = oneri({ ihtiyaclar: [ihtiyac(B, 60)], alimlar: [alim(null, 40), alim(B, 3, { birim: 'adet' }), alim(A, 5, { birim: 'boy' })] }).malzemeler[0]!;
    assert.deepEqual([m.miktar, m.bagsiz, m.baskaBirim], [60, 40, [{ birim: 'adet', miktar: 3 }]], 'başka emrin başka birimli alımı bu emre yazılmaz');
  });
  test('11 (Ş1): B nin malı A ya ayrıldıysa toplam alım B yi sınırlar ve neden yazar', () => {
    const m = oneri({ ihtiyaclar: [ihtiyac(A, 0), ihtiyac(B, 50)], alimlar: [alim(A, 50)] }).malzemeler[0]!;
    assert.deepEqual([m.miktar, m.baskaEmir], [0, 50]);
    const bol = oneri({ ihtiyaclar: [ihtiyac(A, 50), ihtiyac(B, 50)], alimlar: [alim(A, 50)] }).malzemeler[0]!;
    assert.deepEqual([bol.miktar, bol.baskaEmir], [50, 0], 'sınırlamayan alım yazılmaz');
  });
  test('17 (T1): hesaplanmayan açık emrin alımı düşülmez, iptal emrinki düşülür', () => {
    const g = { ihtiyaclar: [ihtiyac(B, 60)], alimlar: [alim(A, 50)] };
    assert.equal(miktar(g), 60);
    assert.equal(miktar({ ...g, ihtiyaclar: [ihtiyac(B, 60), ihtiyac(A, 0, {}, false)] }), 60, 'kopyası okunamayan emir hesapta değildir');
    assert.equal(miktar({ ...g, acikEmirler: new Set([B]) }), 10);
  });
  test('18 (T2): ana işe bağlı alım partilerin toplamından düşer; partisi hesapta olmayan ana işinki düşmez', () => {
    const g = { ihtiyaclar: [ihtiyac(A, 50), ihtiyac(B, 50)], alimlar: [alim(ANA, 100)], ustKayitlar: new Map([[A, [ANA]], [B, [ANA]]]) };
    const m = oneri(g).malzemeler[0]!;
    assert.deepEqual([m.miktar, m.anaIs, m.baskaEmir, m.acik], [0, 100, 0, []]);
    assert.equal(miktar({ ...g, ustKayitlar: new Map() }), 50);
  });
  test('24 (T4a): ikame kaydı olan alternatif istenen karttan düşer, olmayan listede ayrı yazar', () => {
    const g = { ihtiyaclar: [ihtiyac(B, 60)], alimlar: [alim(B, 25, { kartNo: 200 })] };
    assert.deepEqual([miktar(g), oneri(g).listeDisi], [60, [{ kartNo: 200, miktar: 25, birim: 'kg', no: 'ORN-1' }]]);
    const ikameli = { ...g, ikameler: [{ uretimEmriId: B, anaMalzemeNo: HAM, alternatifMalzemeNo: 200 }] };
    assert.deepEqual([miktar(ikameli), oneri(ikameli).listeDisi], [35, []]);
    assert.equal(miktar({ ...g, ikameler: [{ uretimEmriId: A, anaMalzemeNo: HAM, alternatifMalzemeNo: 200 }] }), 60, 'başka emrin ikamesi sayılmaz');
  });
  test('25 (T4b), 16: kartsız kalem sayılır; ihtiyacı okunamayan emir hesaplanmadı döner', () => {
    assert.equal(oneri({ ihtiyaclar: [ihtiyac(B, 60)], alimlar: [alim(B, 5, { kartNo: null, istenenKartNo: null }), alim(A, 5, { kartNo: null })] }).kartsiz, 1);
    assert.deepEqual(oneri({ ihtiyaclar: [ihtiyac(B, 0, {}, false)] }), { hesaplandi: false, malzemeler: [], listeDisi: [], kartsiz: 0 });
  });
  test('26: kesirli miktar bozulmaz', () => {
    assert.equal(miktar({ ihtiyaclar: [ihtiyac(B, 0.3)], alimlar: [alim(B, 0.1)] }), 0.2);
  });
  test('12 (Ş2): karar bekleyen miktar satırın yazıldığı siparişlere paylarıyla dağılır', () => {
    const paylar = bekleyenPaylari([{ malKabulSatirId: 1, net: '30' }, { malKabulSatirId: 1, net: '10' }, { malKabulSatirId: 2, net: '5' }], new Map([[1, 20], [2, 9]]));
    assert.deepEqual(paylar.map((x) => x.miktar), [15, 5, 5]);
  });
  test('24 (gün): açık adımların hepsi plandaysa ilk başlangıç, biri eksikse boş', () => {
    const y = [{ isEmriId: 1, baslangic: '2027-01-05T06:00:00.000Z' }, { isEmriId: 2, baslangic: '2027-01-03T06:00:00.000Z' }];
    const gun = (an: string) => an.slice(0, 10);
    assert.deepEqual([planinIlkGunu([1, 2], y, gun), planinIlkGunu([1, 3], y, gun), planinIlkGunu([], y, gun)], ['2027-01-03', null, null]);
  });
});
