import type { Page } from '@playwright/test';
import { expect, test } from './ortak.ts';

// 5134: Hazırlık şablonu tablosu kendi içinde dikey kaymaz, yalnız sayfa kayar; başlık ve kayıt çubuğu görünür kalır.
test.use({ hesap: 'ornek.yonetici' });

const SABLON = 'Hazırlık şablonu tablosu';

const olc = (page: Page, bolge: string) => page.locator('main.tc-kabuk-icerik').evaluate((m, ad) => {
  const kap = m.querySelector<HTMLElement>(`[role="region"][aria-label="${ad}"]`)!;
  const alan = m.getBoundingClientRect();
  const kutu = (s: string) => {
    const e = m.querySelector(s);
    if (e === null || !e.checkVisibility()) return null;
    const k = e.getBoundingClientRect();
    return { ust: Math.round(k.top - alan.top), alt: Math.round(alan.bottom - k.bottom), boy: Math.round(k.height) };
  };
  return {
    icKayan: [...m.querySelectorAll('*')].filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1 && e.checkVisibility()).map((e) => e.className),
    kapTasma: getComputedStyle(kap).overflowY, sayfa: Math.round(m.scrollTop), alan: Math.round(alan.height),
    baslik: Math.round(kap.querySelector('thead th')!.getBoundingClientRect().top - alan.top),
    cubuk: kutu('.tc-hs-cubuk'),
  };
}, bolge);

test('hazırlık şablonunda yalnız sayfa kayar; başlık ve kayıt çubuğu görünür kalır', async ({ page, ag, ac }) => {
  await ac('/uretim-emirleri/hazirlik-listesi?sekme=sablon');
  const tablo = page.getByRole('region', { name: SABLON });
  await expect(tablo.locator('tbody tr').first()).toBeVisible();
  await tablo.locator('tbody input[type="checkbox"]:enabled').first().click();
  await expect(page.getByRole('region', { name: 'Kaydedilmemiş değişiklikler' })).toBeInViewport();
  await tablo.locator('tbody tr').nth(8).evaluate((e) => { e.scrollIntoView({ block: 'center' }); });
  const o = await olc(page, SABLON);
  expect(o.kapTasma).toBe('clip');
  expect(o.icKayan, 'sayfanın içinde ikinci dikey kaydırma').toEqual([]);
  expect(o.baslik, 'başlık üstte yapışmadı').toBe(0);
  expect(o.cubuk!.alt, 'kayıt çubuğu alta yapışmadı').toBe(0);
  expect(o.cubuk!.boy, 'çubuk ekranın çoğunu örtmez').toBeLessThan(o.alan * 0.45);
  expect(ag.hatalar).toEqual([]);
});
