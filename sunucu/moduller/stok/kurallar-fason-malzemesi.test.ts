import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { fasonMalzemeSirasi, ustFazlasi } from './kurallar.ts';

// 5464 kural 7 ve 2: dönüşte düşecek malzemenin sırası ve alınmayan yerler. Veriler uydurmadır.
type Aday = Parameters<typeof fasonMalzemeSirasi>[0][number];
const aday = (konumKod: string, konumTur: string, serbest: number, d: Partial<Aday> = {}): Aday => ({
  bakiyeId: 1, konumId: konumKod.charCodeAt(0), konumKod, konumTur, partiId: null, parti: null, kaliteDurumu: 'serbest', ilkGiris: '2026-12-01T08:00:00+03:00', sonKullanma: null, kendi: false, serbest: BigInt(serbest) * 1000n, ...d,
});
const sira = (l: Aday[], istenen: number, hak = 1000): [string, number][] => fasonMalzemeSirasi(l, BigInt(istenen) * 1000n, BigInt(hak) * 1000n, '2026-12-28').map((s) => [s.konum, Number(s.miktar) / 1000]);

describe('fason dönüşünde düşecek malzemenin sırası (5464)', () => {
  const S = aday('S', 'sevkiyat', 5, { kendi: true }), K = aday('K', 'raf_gozu', 5, { kendi: true }), R = aday('R', 'raf_gozu', 5), I = aday('I', 'istasyon', 5);
  test('sevkiyat alanı, işin adına duran, depo, en son istasyon', () => {
    assert.deepEqual(sira([I, R, K, S], 18), [['S', 5], ['K', 5], ['R', 5], ['I', 3]]);
  });
  test('sağlam, yeri sonra gelse de şartlıdan önce düşer', () => {
    assert.deepEqual(sira([aday('A', 'raf_gozu', 5, { kaliteDurumu: 'sartli' }), I], 7), [['I', 5], ['A', 2]]);
  });
  test('aynı yerde önce son kullanma tarihi yakın, sonra önce giren', () => {
    const l = [aday('A', 'raf_gozu', 5), aday('B', 'raf_gozu', 5, { ilkGiris: '2026-11-01T08:00:00+03:00' }), aday('C', 'raf_gozu', 5, { sonKullanma: '2027-01-10' })];
    assert.deepEqual(sira(l, 15).map(([k]) => k), ['C', 'B', 'A']);
  });
  test('son kullanma tarihi geçmiş, kişide duran ve başkasının sevkiyat alanındaki malzeme alınmaz', () => {
    assert.deepEqual(sira([aday('A', 'raf_gozu', 5, { sonKullanma: '2026-12-01' }), aday('B', 'kisi', 5), aday('C', 'uretim_cikisi', 5), aday('D', 'sevkiyat', 5), R], 9), [['R', 5]]);
  });
  test('işin kendi lotu, ana işin adına verilmiş lottan önce düşer; ikisi de depodan önce', () => {
    const U = aday('U', 'istasyon', 5, { kendi: true, ustten: true, ilkGiris: '2026-11-01T08:00:00+03:00' });
    const ustle = (hak: number) => fasonMalzemeSirasi([R, U, K], 12000n, 1000000n, '2026-12-28', BigInt(hak) * 1000n).map((s) => [s.konum, Number(s.miktar) / 1000]);
    assert.deepEqual(ustle(9), [['K', 5], ['U', 5], ['R', 2]]);
    assert.deepEqual(ustle(3), [['K', 5], ['U', 3], ['R', 4]], 'ana işin ihtiyacından fazlası 3');
    assert.deepEqual(ustle(0), [['K', 5], ['R', 5]]);
  });
  test('ana işin lotlarında kalan ihtiyacından fazlası; ihtiyacını önce sağlamı karşılar', () => {
    const f = (iyi: number, red: number, bekleyen: number, gereken: number): number[] => { const s = ustFazlasi({ iyi: BigInt(iyi), red: BigInt(red), bekleyen: BigInt(bekleyen) }, BigInt(gereken)); return [s.iyi, s.red, s.bekleyen].map(Number); };
    assert.deepEqual(f(45, 0, 0, 25), [20, 0, 0]);
    assert.deepEqual(f(25, 0, 0, 25), [0, 0, 0]);
    assert.deepEqual(f(25, 20, 0, 25), [0, 20, 0]);
    assert.deepEqual(f(10, 20, 15, 25), [0, 20, 0]);
    assert.deepEqual(f(0, 25, 0, 25), [0, 0, 0]);
    assert.deepEqual(f(45, 0, 5, -5), [45, 0, 5], 'ihtiyacı kalmamış ana iş');
  });
  test('işin hakkı kadar alınır; işin adına duran hakkın dışındadır', () => {
    assert.deepEqual(sira([R, I], 9, 3), [['R', 3]]);
    assert.deepEqual(sira([K, R], 9, 0), [['K', 5]]);
  });
});
