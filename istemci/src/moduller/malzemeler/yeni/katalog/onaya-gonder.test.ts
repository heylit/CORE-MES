import { expect, test } from 'vitest';
import { gitmeyenMetni, ISTEKTE_KART } from './onaya-gonder.ts';

// Sunucu 200 kartı alır, 201'i reddeder (toplu-onay.test.ts, K16).
test('bir istekte giden kart sayısı sunucunun sınırını geçmez', () => { expect(ISTEKTE_KART).toBe(200); });

test('gitmeyen kartlar nedenine göre toplanır, uzun liste kısalır', () => {
  const kart = (stok_kodu: string | null, neden: string) => ({ kimlik: 'k', stok_kodu, gonderildi: false, neden });
  expect(gitmeyenMetni([...[1, 2, 3, 4, 5].map((n) => kart(`ORN-${String(n)}`, 'Birimi boş.')), kart(null, 'Kart bulunamadı.')]))
    .toBe('6 kart gönderilemedi. ORN-1, ORN-2, ORN-3 ve 2 kart: Birimi boş. Silinmiş kart: Kart bulunamadı.');
});
