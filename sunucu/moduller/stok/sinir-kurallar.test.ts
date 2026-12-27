import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { sinirBirimleri, type SinirUyesi } from './sinir-kurallar.ts';

// 1: partilere dağıtılmış iş; 2 ve 3 partileri. Öteki emirler testte eklenir.
const uye = (id: number, ustId: number | null, ek: Partial<SinirUyesi> = {}): SinirUyesi => ({ id, ustId, ustKayit: false, ayrildigiEmirId: null, ...ek });
const KOK = uye(1, null, { ustKayit: true });
const birimler = (uyeler: SinirUyesi[], emirler: number[], katilan: Record<number, number> = {}): Record<number, number> =>
  Object.fromEntries(sinirBirimleri(uyeler.map((x) => ({ emirId: x.id, birimId: katilan[x.id] ?? x.id })), uyeler, emirler).map((x) => [x.emirId, x.birimId]));

describe('kardeşin fazla aldığı hangi birimde aranır (5293)', () => {
  test('partiler ayrı birimdir; dağıtılmış iş onları birleştirmez', () => {
    assert.deepEqual(birimler([KOK, uye(2, 1), uye(3, 1)], [3]), { 1: 1, 2: 2, 3: 3 });
  });
  test('hatalı ayrılan kol ayrıldığı partinin birimindedir; kardeş açılmış olsa da', () => {
    assert.deepEqual(birimler([KOK, uye(2, 1), uye(3, 1), uye(4, 1, { ayrildigiEmirId: 2 })], [3]), { 1: 1, 2: 2, 3: 3, 4: 2 });
  });
  test('hatalı kaydı olmayan kol üst işinin birimindedir', () => {
    assert.deepEqual(birimler([KOK, uye(2, 1), uye(3, 1), uye(4, 2)], [3]), { 1: 1, 2: 2, 3: 3, 4: 2 });
  });
  test('kolun kolu zincirle bulunur; katılmış kol katıldığı işin birimindedir', () => {
    const uyeler = [KOK, uye(2, 1), uye(3, 1), uye(4, 2, { ayrildigiEmirId: 2 }), uye(5, 2, { ayrildigiEmirId: 4 })];
    assert.deepEqual(birimler(uyeler, [3]), { 1: 1, 2: 2, 3: 3, 4: 2, 5: 2 });
    assert.deepEqual(birimler([...uyeler, uye(6, 2)], [3], { 4: 6 }), { 1: 1, 2: 2, 3: 3, 4: 2, 5: 2, 6: 2 });
  });
  test('sorulan işin kendi kolları ayrı kalır', () => {
    assert.deepEqual(birimler([KOK, uye(2, 1), uye(3, 1), uye(4, 2, { ayrildigiEmirId: 2 }), uye(5, 4, { ayrildigiEmirId: 4 })], [2]), { 1: 1, 2: 2, 3: 3, 4: 4, 5: 5 });
  });
  test('birbirini gösteren kayıt sonsuz dönmez', () => {
    assert.equal(birimler([uye(2, null, { ayrildigiEmirId: 3 }), uye(3, null, { ayrildigiEmirId: 2 }), uye(4, null)], [4])[4], 4);
  });
});
