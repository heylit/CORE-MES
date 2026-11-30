import { expect, test } from './ortak.ts';
import type { Page } from '@playwright/test';

// 3943: eylemli bildirimde (ileti + "Etiketlere git" + kapat) metin sütunu ezilmez; telefonda pencere açıkken (bildirim daralır) ve
// %130 yazıda da metin okunur genişlikte kalır, düğmeler dokunma boyundadır, hiçbir parça kutudan taşmaz. Bildirim stili ortak
// bileşenindir; içerik sayfaya elle konur (ORN- sentetik).
const ILETI = 'Refakat kartı ORN-UE-70-P1 açıldı ve bu teslimle geliyor; etiketi basmadan parçayı istasyondan çıkarmayın';

async function bildirimKoy(page: Page, pencere: boolean): Promise<void> {
  await page.evaluate(([ileti, perde]) => {
    let k = document.querySelector('.tc-bildirimler');
    if (k === null) { k = document.createElement('div'); k.className = 'tc-bildirimler'; document.body.appendChild(k); }
    k.innerHTML = '<div class="tc-bildirim tc-bildirim-bilgi" role="status"><svg class="tc-simge tc-simge-o" viewBox="0 0 24 24"></svg>'
      + `<p class="tc-bildirim-mesaj">${ileti}</p><button type="button" class="tc-bildirim-eylem">Etiketlere git</button>`
      + '<button type="button" class="tc-bildirim-kapat" aria-label="Bildirimi kapat"><svg class="tc-simge tc-simge-k" viewBox="0 0 24 24"></svg></button></div>';
    if (perde && document.querySelector('.tc-perde') === null) { const p = document.createElement('div'); p.className = 'tc-perde'; document.body.appendChild(p); }
  }, [ILETI, pencere] as const);
}

for (const buyuk of [false, true]) {
  for (const pencere of [false, true]) {
    test(`eylemli bildirimde metin ezilmez${buyuk ? ' (%130 yazı)' : ''}${pencere ? ', pencere açıkken' : ''}`, async ({ page, ac }) => {
      if (buyuk) await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => {
        const st = document.createElement('style');
        st.textContent = ':root { --yazi-xs: 15.6px; --yazi-s: 18.2px; --yazi-m: 20.8px; --yazi-l: 23.4px; --yazi-xl: 31.2px; } html { font-size: 130%; }';
        document.head.appendChild(st);
      }));
      await ac('/');
      await bildirimKoy(page, pencere);
      const o = await page.locator('.tc-bildirim').evaluate((b) => {
        const k = b.getBoundingClientRect();
        const r = (s: string) => b.querySelector(s)!.getBoundingClientRect();
        const m = r('.tc-bildirim-mesaj');
        return {
          kutu: Math.round(k.width), mesaj: Math.round(m.width), eylem: Math.round(r('.tc-bildirim-eylem').height), kapat: Math.round(r('.tc-bildirim-kapat').height),
          tasan: [...b.children].filter((c) => { const x = c.getBoundingClientRect(); return x.left < k.left - 1 || x.right > k.right + 1; }).map((c) => c.className.toString()),
          ekrandan: Math.ceil(k.right - document.documentElement.clientWidth),
        };
      });
      const s = JSON.stringify(o);
      // Önceden 360'ta 25 px, %130'da 0 px, genişte 129 px idi. Metin en az beş blok (160 px) ya da kutunun yarısıdır.
      expect(o.mesaj, s).toBeGreaterThanOrEqual(Math.min(160, Math.round(o.kutu / 2)));
      expect(o.eylem, s).toBeGreaterThanOrEqual(44);
      expect(o.kapat, s).toBeGreaterThanOrEqual(44);
      expect(o.tasan, s).toEqual([]);
      expect(o.ekrandan, s).toBeLessThanOrEqual(0);
    });
  }
}
