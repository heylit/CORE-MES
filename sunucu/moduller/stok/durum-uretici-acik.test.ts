import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { bulguMetni, durumUreticiOrtami, type Senaryo } from './durum-uretici-ortak.test.ts';

// Bilinen açık hatalar: her satır hatanın bugün hâlâ çıktığını ister. Hatayı düzelten iş bu testi düşürür; satır o zaman
// durum-uretici.test.ts'teki NOBET listesine taşınır (beklenen yumuşak liste boş) ve hata bir daha geri gelemez.
const ACIK: { kart: number; beklenen: string; senaryo: Senaryo }[] = [];
describe('5154 stok durum üreteci: bilinen açık hatalar (gerçek PostgreSQL)', () => {
  const u = durumUreticiOrtami('stok_durum_uretici_acik');
  // Liste boşken dosyada hiç test kalmasın: koşucu sıfır testi kırmızı sayar.
  test('her satırın kartı, beklenen bulgusu var ve satır bir kez yazılmış', () => {
    assert.ok(ACIK.every((a) => a.kart > 0 && a.beklenen.trim() !== ''), 'kartı ya da beklenen bulgusu olmayan satır');
    assert.equal(new Set(ACIK.map((a) => `${a.kart} ${JSON.stringify(a.senaryo)}`)).size, ACIK.length, 'aynı satır iki kez yazılmış');
  });
  for (const [i, { kart, beklenen, senaryo }] of ACIK.entries()) test(`${kart} hâlâ açık (satır ${i + 1})`, async () => {
    const r = await u.kos(senaryo);
    const cikan = [...r.yumusak, ...(r.bulgu ? [r.bulgu] : [])].map(bulguMetni);
    assert.ok(cikan.includes(beklenen), `${kart} artık çıkmıyor: satırı durum-uretici.test.ts NOBET listesine taşıyın.\nbeklenen ${beklenen}\nçıkan ${JSON.stringify(cikan)}\n${r.iz.join('\n')}`);
  });
});
