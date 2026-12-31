import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LOT_LISTESI_ILETILERI as I, lotlaraBol, lotListesiIhlali, lotToplamiIletisi } from '#paylasilan/kontrol-lotu-bolme.ts';
import {
  lotlardanAyrilabilir, lotlariDengele, lotlarinHali, lottanAyirmaIhlali, lottaYokIletisi, lotunEksikParcasi, siradakiLotNo, type DengelenenLot, type KontrolLotuKaydi,
} from './kontrol-lotu-kurallar.ts';

const lot = (no: number, adet: number, ek: Partial<DengelenenLot> = {}): DengelenenLot => ({ no, adet, kararli: false, sayilan: 0, ...ek });

test('5682: parça lot büyüklüğüne bölünür, son lot kalanı alır, tek parçalık lot oluşmaz', () => {
  assert.deepEqual(lotlaraBol(500, 200), { adetler: [200, 200, 100], tekParcaEklendi: false });
  assert.deepEqual(lotlaraBol(400, 200), { adetler: [200, 200], tekParcaEklendi: false });
  assert.deepEqual(lotlaraBol(401, 200), { adetler: [200, 201], tekParcaEklendi: true });
  assert.deepEqual(lotlaraBol(100, 2), { adetler: Array.from({ length: 50 }, () => 2), tekParcaEklendi: false });
});

test('5682: tek lota bölünmez, 50 lotu aşmaz, lot büyüklüğü en az 2 tam sayıdır', () => {
  for (const boy of [0, 1, -5, 2.5, Number.NaN]) assert.deepEqual(lotlaraBol(500, boy), { ihlal: I.boy });
  for (const boy of [500, 499, 900]) assert.deepEqual(lotlaraBol(500, boy), { ihlal: I.tekLot });
  assert.deepEqual(lotlaraBol(102, 2), { ihlal: I.cokLot });
  assert.deepEqual(lotlaraBol(101, 2), { adetler: [...Array.from({ length: 49 }, () => 2), 3], tekParcaEklendi: true });
});

test('5682: elle yazılan lotların toplamı operasyonun adedidir', () => {
  assert.equal(lotListesiIhlali([200, 150, 150], 500), null);
  assert.equal(lotListesiIhlali([200, 200], 500), lotToplamiIletisi(400, 500));
  assert.equal(lotListesiIhlali([499, 1], 500), I.boy);
  assert.equal(lotListesiIhlali([500], 500), I.tekLot);
});

test('5682: lot numarası yeniden kullanılmaz', () => {
  assert.equal(siradakiLotNo([]), 1001);
  assert.equal(siradakiLotNo([1001, 1004, 1002]), 1005);
});

test('5682: ayrılan adet sondan, karar verilmemiş lotlardan düşer', () => {
  assert.deepEqual(lotlariDengele([lot(1, 200), lot(2, 200), lot(3, 100)], 350, 4), { lotlar: [{ no: 1, adet: 200 }, { no: 2, adet: 150 }, { no: 3, adet: 0 }], eksik: 0 });
  assert.deepEqual(lotlariDengele([lot(1, 200, { kararli: true }), lot(2, 200), lot(3, 100, { kararli: true })], 450, 4),
    { lotlar: [{ no: 1, adet: 200 }, { no: 2, adet: 150 }, { no: 3, adet: 100 }], eksik: 0 });
});

test('5682: karara bağlanmış lot ve sayılmış parça azalmadan etkilenmez, karşılanamayan adet eksik döner', () => {
  const lotlar = [lot(1, 200, { kararli: true }), lot(2, 200, { sayilan: 150 })];
  assert.equal(lotlardanAyrilabilir(lotlar), 50);
  assert.deepEqual(lotlariDengele(lotlar, 320, 3), { lotlar: [{ no: 1, adet: 200 }, { no: 2, adet: 150 }], eksik: 30 });
});

test('5682: azalma sonunda kalan tek parça önceki karar verilmemiş lota eklenir, yoksa tek parça kalır', () => {
  assert.deepEqual(lotlariDengele([lot(1, 200), lot(2, 100)], 201, 3).lotlar, [{ no: 1, adet: 201 }, { no: 2, adet: 0 }]);
  assert.deepEqual(lotlariDengele([lot(1, 200, { kararli: true }), lot(2, 100)], 201, 3).lotlar, [{ no: 1, adet: 200 }, { no: 2, adet: 1 }]);
});

test('5682: artış karar verilmemiş son lota, yoksa yeni lota yazılır', () => {
  assert.deepEqual(lotlariDengele([lot(1, 200), lot(2, 100, { kararli: true })], 330, 3).lotlar, [{ no: 1, adet: 230 }, { no: 2, adet: 100 }]);
  assert.deepEqual(lotlariDengele([lot(4, 200, { kararli: true })], 230, 6).lotlar, [{ no: 4, adet: 200 }, { no: 6, adet: 30 }]);
});

test('5682: öteki lotun kabul edilmiş parçası bu lotun parçası sayılmaz', () => {
  assert.equal(lotunEksikParcasi({ duran: 200, otekiKabulSayilmamis: 200, buLotSayilmamis: 200 }), 200);
  assert.equal(lotunEksikParcasi({ duran: 280, otekiKabulSayilmamis: 200, buLotSayilmamis: 200 }), 120);
  assert.equal(lotunEksikParcasi({ duran: 200, otekiKabulSayilmamis: 0, buLotSayilmamis: 200 }), 0);
  assert.equal(lotunEksikParcasi({ duran: null, otekiKabulSayilmamis: 200, buLotSayilmamis: 200 }), 0);
});

test('5682: hatalı ayrılan yalnız kendi lotundan düşer, öteki lot değişmez; kararla geri dönmeyen parça lotun adedinde görünür', () => {
  const lotlar = [{ no: 1001, adet: 200 }, { no: 1002, adet: 200 }, { no: 1003, adet: 100 }];
  const hal = (hedef: number, ayrilan: [number, number][], durumlar: [number, KontrolLotuKaydi][] = []) =>
    lotlarinHali({ lotlar, ayrilanlar: new Map(ayrilan), durumlar: new Map(durumlar), hedef, yeniNo: 1004 });
  assert.deepEqual(hal(497, [[1002, 3]]).lotlar.map((l) => [l.no, l.sira, l.toplam, l.adet, l.ayrilan]), [[1001, 1, 3, 200, 0], [1002, 2, 3, 200, 3], [1003, 3, 3, 100, 0]]);
  assert.deepEqual(hal(347, [[1002, 3]]).lotlar.map((l) => [l.no, l.adet, l.ayrilan]), [[1001, 200, 0], [1002, 150, 3]], 'ayrıca 150 parça bölündü');
  assert.equal(hal(497, [[1002, 3]], [[1001, { kararli: true, kabul: true, saglam: 0, hurda: 0 }], [1002, { kararli: false, kabul: false, saglam: 30, hurda: 10 }]]).ayrilabilir, 257);
  assert.deepEqual(hal(150, [], [[1001, { kararli: true, kabul: true, saglam: 0, hurda: 0 }]]), { lotlar: [{ no: 1001, sira: 1, toplam: 1, adet: 200, ayrilan: 0, kararli: true, kabul: true, saglam: 0, hurda: 0 }], eksik: 50, ayrilabilir: 0 });
});

test('5682: lottan ayrılan hatalı, o lotta duran sayılmamış ya da sayılmış parçayı aşmaz', () => {
  const l = { no: 1002, sira: 2, toplam: 3, adet: 200, ayrilan: 3, kararli: false, kabul: false, saglam: 40, hurda: 7 };
  assert.equal(lottanAyirmaIhlali(l, 150, false), null);
  assert.equal(lottanAyirmaIhlali(l, 151, false), lottaYokIletisi(150, false));
  assert.equal(lottanAyirmaIhlali(l, 40, true), null);
  assert.equal(lottanAyirmaIhlali(l, 41, true), lottaYokIletisi(40, true));
});
