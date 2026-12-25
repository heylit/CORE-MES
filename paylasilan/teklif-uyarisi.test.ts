import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gerekceNotu, surumunGerekcesi, teklifUyarilari } from './teklif-uyarisi.ts';

test('uyarı: sıfır fiyatlı kalem sayılır, boş fiyat sayılmaz; geçerlilik günü dahildir', () => {
  const bugun = '2026-12-24';
  assert.deepEqual(teklifUyarilari({ fiyatlar: ['0', '0.0000', '', '12.5'], gecerlilik: null, bugun }), ['2 kalemin birim fiyatı 0.']);
  assert.deepEqual(teklifUyarilari({ fiyatlar: ['0.0001'], gecerlilik: bugun, bugun }), []);
  assert.deepEqual(teklifUyarilari({ fiyatlar: [], gecerlilik: '2026-12-23', bugun }), ['Geçerlilik tarihi geçmiş.']);
  assert.deepEqual(teklifUyarilari({ fiyatlar: ['1'], gecerlilik: '', bugun }), []);
});

test('gerekçe notu: aynı sürümün gerekçeleri birlikte durur, başka sürümün notu taşınmaz ve gösterilmez', () => {
  const ilk = gerekceNotu(1, 'verildi', 'Numune', null);
  assert.equal(gerekceNotu(1, 'kabul edildi', 'Geç kayıt', ilk), `${ilk}\nSürüm 1 uyarıyla kabul edildi. Gerekçe: Geç kayıt`);
  assert.equal(gerekceNotu(2, 'verildi', 'Numune', ilk), 'Sürüm 2 uyarıyla verildi. Gerekçe: Numune');
  assert.equal(surumunGerekcesi(ilk, 1), ilk);
  assert.equal(surumunGerekcesi(ilk, 11), null);
  assert.equal(surumunGerekcesi('Fiyat yüksek', 1), null);
  const uzun = 'x'.repeat(200);
  assert.ok(gerekceNotu(99, 'kabul edildi', uzun, gerekceNotu(99, 'verildi', uzun, null)).length <= 500);
});
