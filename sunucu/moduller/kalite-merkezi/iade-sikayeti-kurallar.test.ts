import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SIKAYET_BASKA_MUSTERI, SIKAYET_BASKA_PARCA, SIKAYET_KAPALI, SIKAYET_YOK, iadeninActigiMi, sikayetEngeli } from './iade-sikayeti-kurallar.ts';

const G = { kaynak: 'Müşteri şikâyeti', durum: 'Açık', parcaNo: 'orn-1 ' };
const A = { malzemeKod: 'ORN-1', musteriFirmaId: 4, bagliMusteriler: [4] };

test('şikâyet seçimi: yalnız açık müşteri şikâyeti, parçası ve bilinen müşterisi uyan', () => {
  assert.equal(sikayetEngeli(G, A), null, 'parça no büyük küçük harf ve boşluk farkıyla aynıdır');
  assert.equal(sikayetEngeli({ ...G, parcaNo: '' }, { ...A, bagliMusteriler: [] }), null, 'parça nosu yazılmamış şikâyet her parçada seçilir');
  assert.deepEqual([sikayetEngeli(null, A), sikayetEngeli({ ...G, kaynak: 'Final muayene' }, A)], [{ ileti: SIKAYET_YOK, yok: true }, { ileti: SIKAYET_YOK, yok: true }]);
  assert.deepEqual(sikayetEngeli({ ...G, durum: 'Kapalı' }, A), { ileti: SIKAYET_KAPALI, yok: false });
  assert.deepEqual([sikayetEngeli({ ...G, parcaNo: 'ORN-2' }, A)?.ileti, sikayetEngeli(G, { ...A, malzemeKod: null })?.ileti], [SIKAYET_BASKA_PARCA, SIKAYET_BASKA_PARCA]);
  assert.deepEqual(sikayetEngeli(G, { ...A, bagliMusteriler: [4, 8] }), { ileti: SIKAYET_BASKA_MUSTERI, yok: false });
});

test('sistemin açtığı kayıt kimliğinden tanınır; elle açılmış şikâyet değildir', () => {
  assert.deepEqual(['ncr-iade-12', 'ncr-iade-12-karar', 'ncr-iade-', 'ncr-iade-x1', 'ncr-a1'].map(iadeninActigiMi), [true, true, false, false, false]);
});
