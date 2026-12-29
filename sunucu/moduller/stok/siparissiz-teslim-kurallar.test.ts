import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { siparissizTeslimSonucu, type TeslimSatiri, type TeslimSiparisi } from './siparissiz-teslim-kurallar.ts';

// Numaralar uydurmadır.
describe('siparişsiz alınmış teslimin durumu (5588, saf)', () => {
  const siparis = (id: number, malzemeId: number | null = 1, bekler = true): TeslimSiparisi => ({ id, siparisNo: `ORN-SP-${String(id)}`, bekler, malzemeId });
  const kabul = (siparisSatirId: number, miktar: string, malzemeId = 1): TeslimSatiri => ({ satirId: siparisSatirId * 10, siparisSatirId, malKabulId: siparisSatirId, malKabulNo: `ORN-MK-${String(siparisSatirId)}`, zaman: '2026-12-20T09:00:00+03:00', malzemeId, miktar });
  const bul = (siparisler: TeslimSiparisi[], kabuller: TeslimSatiri[]) => { const s = siparissizTeslimSonucu({ malzemeId: 1 }, siparisler, kabuller); return s === null ? null : [s.tur, s.siparisNo, s.siparistenGelen]; };

  test('aynı kart başka siparişten alınmışsa iki kez girmiş sayılmaz', () => {
    assert.deepEqual(bul([siparis(1)], [kabul(2, '50')]), ['bagsiz', 'ORN-SP-1', 0n]);
    assert.equal(bul([siparis(1, 1, false)], [kabul(2, '50')]), null);
  });
  test('kendi siparişinden gelenler toplanır; yalnız alınan siparişin numarası yazar', () => {
    assert.deepEqual(bul([siparis(1), siparis(3), siparis(4)], [kabul(1, '20.500'), kabul(3, '10'), kabul(2, '50'), kabul(4, '5', 9)]), ['cift', 'ORN-SP-1, ORN-SP-3', 30_500n]);
  });
  test('kartı bilinmeyen sipariş satırı mal bekliyorsa bağlanmamış sayılır', () => {
    assert.deepEqual(bul([siparis(1, null)], []), ['bagsiz', 'ORN-SP-1', 0n]);
    assert.equal(bul([siparis(1, 9)], []), null);
  });
});
