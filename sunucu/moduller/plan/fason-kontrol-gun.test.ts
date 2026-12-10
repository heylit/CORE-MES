import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { icAdimlar } from './kurallar.ts';

// 4298 D3: rotadan denenen emirde (Hızlı dene, yeni emir önizlemesi) dış kontrol adımı iş olmaz; günü fasonun ardından beklenir, gün
// boşsa motor ayarının fason süresi. 4362: motor onu fason gibi bilir: muayene payına girmez (iki kez sayılmaz).
describe('plan icAdimlar: rotadaki dış kontrol adımı (4298 D3; saf)', () => {
  const ic = (sira: number) => ({ sira, fason: null, kontrolDisi: null });
  const fason = (sira: number, terminGun: number | null = 3) => ({ sira, fason: { terminGun }, kontrolDisi: null, kontrolTuru: 'gkk' });
  const dis = (sira: number, terminGun: number | null) => ({ sira, fason: null, kontrolDisi: { terminGun } });
  const satir = (l: Parameters<typeof icAdimlar>[0]) => icAdimlar(l, 7).map((x) => [x.a.sira, x.fasonBekleGun, x.muayeneBekleGun]);

  test('dış kontrol iş olmaz; ardıl fason termini + dış günü bekler, payda dış kontrol yok', () => {
    assert.deepEqual(satir([ic(1), fason(2), dis(3, 2), ic(4)]), [[1, 0, 0], [4, 5, 0]]);
  });
  test('gün boşsa fason süresi (iki kol); dış kontrol beklemesi ardıldan sonra sıfırlanır', () => {
    assert.deepEqual(satir([ic(1), fason(2), dis(3, null), ic(4)]), [[1, 0, 0], [4, 3 + 7, 0]]);
    assert.deepEqual(satir([ic(1), fason(2, null), dis(3, 1), ic(4), ic(5)]), [[1, 0, 0], [4, 7 + 1, 0], [5, 0, 0]]);
  });
  test('4362: iç -> dış kontrol -> iç: ardıl yalnız dış kontrol gününü bekler', () => {
    assert.deepEqual(satir([ic(1), dis(2, 2), ic(3)]), [[1, 0, 0], [3, 2, 0]]);
  });
});
