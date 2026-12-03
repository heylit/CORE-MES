import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { icAdimlar } from './kurallar.ts';

// 4194 a: rotadan denenen emirde (Hızlı dene, yeni emir önizlemesi) kaynağında muayene süresi fason termininin arkasına beklenir.
describe('plan icAdimlar: fason termini ve kaynağında muayene (4194; saf)', () => {
  const ic = (sira: number) => ({ sira, fason: null });
  const fason = (sira: number, kontrolTuru: string, muayeneSuresiSaat: string | null, terminGun: number | null = 3) =>
    ({ sira, fason: { terminGun }, kontrolTuru, muayeneSuresiSaat });
  const bekleme = (l: Parameters<typeof icAdimlar>[0]) => icAdimlar(l, 7).map((x) => [x.a.sira, x.fasonBekleGun]);
  const muayene = (l: Parameters<typeof icAdimlar>[0]) => icAdimlar(l, 7).map((x) => [x.a.sira, x.muayeneBekleGun]);

  test('kaynağında muayene: termin + muayene süresi; süre boşsa yalnız termin', () => {
    assert.deepEqual(bekleme([ic(1), fason(2, 'kaynakta', '12.00'), ic(3)]), [[1, 0], [3, 3.5]]);
    assert.deepEqual(bekleme([ic(1), fason(2, 'kaynakta', null), ic(3)]), [[1, 0], [3, 3]]);
    assert.deepEqual(bekleme([ic(3), fason(2, 'kaynakta', '12.00'), ic(1)]), [[1, 0], [3, 3.5]], 'girdi sırasız gelse de rota sırasıyla');
    // Motor rotadaki fasonun süresini kendisi bilir; ona ayrıca yalnız muayene payı gider.
    assert.deepEqual(muayene([ic(1), fason(2, 'kaynakta', '12.00'), ic(3)]), [[1, 0], [3, 0.5]]);
    assert.deepEqual(muayene([ic(1), fason(2, 'gkk', '12.00'), ic(3)]), [[1, 0], [3, 0]]);
  });
  test('GKK ve kontrolsüzde muayene süresi sayılmaz; termini girilmemiş fason motor ayarının süresidir', () => {
    assert.deepEqual(bekleme([ic(1), fason(2, 'gkk', '12.00'), ic(3)]), [[1, 0], [3, 3]]);
    assert.deepEqual(bekleme([ic(1), fason(2, 'kontrolsuz', null), fason(3, 'kaynakta', '24', null), ic(4)]), [[1, 0], [4, 3 + 7 + 1]]);
  });
});
