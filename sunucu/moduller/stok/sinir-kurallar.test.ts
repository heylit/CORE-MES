import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { sinirBirimleri, type SinirUyesi } from './sinir-kurallar.ts';

// 1: partilere dağıtılmış iş; 2 ve 3 partileri. Öteki emirler testte eklenir.
const uye = (id: number, ustId: number | null, ek: Partial<SinirUyesi> = {}): SinirUyesi => ({ id, ustId, ustKayit: false, ayrildigiEmirId: null, ...ek });
const KOK = uye(1, null, { ustKayit: true });
const birimler = (uyeler: SinirUyesi[], emirler: number[], katilan: Record<number, number> = {}): Record<number, number> =>
  Object.fromEntries(sinirBirimleri(uyeler.map((x) => ({ emirId: x.id, birimId: katilan[x.id] ?? x.id })), uyeler, emirler).map((x) => [x.emirId, x.birimId]));

describe('ailenin fazla aldığı hangi birimde aranır (5293)', () => {
  test('sorulan işin dışındakiler tek birimdir: öteki partiler ve onlardan ayrılan kollar', () => {
    const uyeler = [KOK, uye(2, 1), uye(3, 1), uye(4, 1, { ayrildigiEmirId: 2 }), uye(5, 2), uye(6, 1)];
    assert.deepEqual(birimler(uyeler, [3]), { 1: 0, 2: 0, 3: 3, 4: 0, 5: 0, 6: 0 });
  });
  test('sorulan işin kolları ayrı kalır; kolun kolu zincirle bulunur, kardeş açılmış olsa da', () => {
    const uyeler = [KOK, uye(2, 1), uye(3, 1), uye(4, 1, { ayrildigiEmirId: 2 }), uye(5, 1, { ayrildigiEmirId: 4 }), uye(6, 2)];
    assert.deepEqual(birimler(uyeler, [2]), { 1: 0, 2: 2, 3: 0, 4: 4, 5: 5, 6: 6 });
  });
  test('katılmış kol katıldığı kolun birimindedir', () => {
    const uyeler = [KOK, uye(2, 1), uye(3, 1), uye(4, 2, { ayrildigiEmirId: 2 }), uye(5, 2)];
    assert.deepEqual(birimler(uyeler, [2], { 4: 5 }), { 1: 0, 2: 2, 3: 0, 4: 5, 5: 5 });
    assert.deepEqual(birimler(uyeler, [3], { 4: 5 }), { 1: 0, 2: 0, 3: 3, 4: 0, 5: 0 });
  });
  test('dağıtılmış iş de sorulan emirlerdeyken partiler onun kolu sayılmaz', () => {
    const uyeler = [KOK, uye(2, 1), uye(3, 1), uye(4, 2, { ayrildigiEmirId: 2 })];
    assert.deepEqual(birimler(uyeler, [3, 1]), { 1: 1, 2: 0, 3: 3, 4: 0 });
  });
  test('birbirini gösteren kayıt sonsuz dönmez', () => {
    assert.equal(birimler([uye(2, null, { ayrildigiEmirId: 3 }), uye(3, null, { ayrildigiEmirId: 2 }), uye(4, null)], [4])[2], 0);
  });
});
