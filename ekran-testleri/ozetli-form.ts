import type { Locator, Page } from '@playwright/test';
import { expect, tasmaOlc } from './ortak.ts';

// Özetli formların (OzetliForm) ortak ölçüleri. `pencere` formun durduğu penceredir.
export const alanlar = (pencere: Locator) => pencere.locator('.tc-ozf-ana');
export const kaydet = (pencere: Locator) => pencere.getByRole('button', { name: /^Kaydet(?!,)/ });
export const kayma = (pencere: Locator) => alanlar(pencere).evaluate((e) => e.scrollHeight - e.clientHeight);
// Kutusuna ya da ekrana sığmayan yazı: pencere kendi içinde kırptığı için belge ölçüsü bunu göstermez.
// Uzun ad ve sokak adresi tek satırlık kutuda kayar: `data-kayan` onları ayırır. Bölümün boş ipucu telefonda bilerek kısalır (firma formu).
const kesilenler = (pencere: Locator) => pencere.evaluate((p) => [...p.querySelectorAll<HTMLElement>('input:not([type=radio], [data-kayan]), button, label, b, small:not(summary > small:not([data-dolu])), em, span, h2, h3, p')].filter((e) => {
  const k = e.getBoundingClientRect();
  return k.width > 1 && ((e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline') || k.right > window.innerWidth + 1);
}).map((e) => `${e.tagName}: ${(e instanceof HTMLInputElement ? e.value : e.textContent ?? '').slice(0, 40)}`));
export const sigar = async (page: Page, pencere: Locator) => {
  expect(await kesilenler(pencere)).toEqual([]);
  expect(await alanlar(pencere).evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await expect(kaydet(pencere)).toBeInViewport({ ratio: .99 });
};
// Yazılan kutu ve Kaydet, klavye açıkken de ekranda kalır.
export const klavyeAcikGorunur = async (pencere: Locator) => {
  for (const kutu of await alanlar(pencere).locator('input:not([type=radio], [type=checkbox]), select, textarea').all()) {
    if (!await kutu.isVisible()) continue;
    await kutu.focus();
    await expect(kutu).toBeInViewport({ ratio: 1 });
    await expect(kaydet(pencere)).toBeInViewport({ ratio: 1 });
  }
};
