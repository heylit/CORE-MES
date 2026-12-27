import type { Page } from '@playwright/test';
import { expect, test } from './ortak.ts';

// Masaüstü penceresi (5371 D2): Chromium'un belge resim-içinde-resim penceresi gerçekten açılır. Başsız tarayıcı pencereyi ekran boyunda
// verir; istenen ölçü ve üstte durma burada denenemez. Pencere ayrı sekme gibi listelenir: context.pages().
test.use({ hesap: 'ornek.mudur' });
test.beforeEach(({}, bilgi) => { test.skip(bilgi.project.name !== 'g1280', 'pencere masaüstü tarayıcısındadır; genişlikten bağımsız'); });

type Rir = { documentPictureInPicture: { window: Window | null } };
const acikMi = (page: Page) => page.evaluate(() => (globalThis as unknown as Rir).documentPictureInPicture.window !== null);
const pencereyiKapat = (page: Page) => page.evaluate(() => { (globalThis as unknown as Rir).documentPictureInPicture.window?.close(); });
const niyet = (page: Page) => page.evaluate(() => sessionStorage.getItem('tmi-widget-masaustu'));

async function masaustuneAl(page: Page): Promise<Page> {
  await page.getByRole('button', { name: /Widget panelini aç/ }).click();
  const gelen = page.context().waitForEvent('page');
  await page.getByRole('button', { name: 'Masaüstüne al' }).click();
  const pencere = await gelen;
  await expect(pencere.locator('.tc-wg-kutu').first()).toBeVisible();
  return pencere;
}

test('tek basışla açılır; widget ve tuşlar çizilir, kişi ve firma adı yoktur (T7)', async ({ page, ac }) => {
  await ac('/musteri-tedarikci');
  const once = page.context().pages().length;
  const pencere = await masaustuneAl(page);
  expect(page.context().pages()).toHaveLength(once + 1);
  await expect(pencere.locator('.tc-wg-tuslar a')).toHaveCount(4);
  // Örnek müşterinin ve örnek kişinin adı ana sayfada durur, masaüstünde durmaz.
  await expect(page.getByText(/Ornek Musteri/).first()).toBeAttached();
  await expect(pencere.locator('body')).not.toContainText(/Ornek Musteri|ORN Deneme Tedarik|Örnek Müdür/i);
  await expect(page.getByRole('region', { name: 'Widget şeridi' })).toBeVisible();
});

test('yenilenince ilk basışta geri gelir; basış işini yapar, yazılan kaybolmaz (T8, T18)', async ({ page, ac }) => {
  await ac('/siparisler');
  await masaustuneAl(page);
  await page.reload();
  const alan = page.locator('main input[type="search"], main [role="searchbox"]').first();
  await expect(alan).toBeVisible();
  expect(await acikMi(page)).toBe(false);
  await alan.click();
  await expect.poll(() => acikMi(page)).toBe(true);
  await page.keyboard.type('ORN');
  await expect(alan).toHaveValue('ORN');
});

test('kişi kapatınca yenilemeden sonra kendiliğinden açılmaz', async ({ page, ac }) => {
  await ac('/siparisler');
  await masaustuneAl(page);
  await pencereyiKapat(page);
  await expect.poll(() => niyet(page)).toBeNull();
  await page.reload();
  const alan = page.locator('main input[type="search"], main [role="searchbox"]').first();
  await alan.click();
  await alan.fill('ORN');
  expect(await acikMi(page)).toBe(false);
});

test('penceredeki tuş ana sayfada açılır, pencere yerinde kalır (P4)', async ({ page, ac }) => {
  await ac('/siparisler');
  const pencere = await masaustuneAl(page);
  await pencere.getByRole('link', { name: /^Talep onayı/ }).click();
  await expect(page).toHaveURL(/\/satin-alma\/onaylar/);
  expect(await acikMi(page)).toBe(true);
  await expect(pencere.locator('.tc-wg-tuslar a')).toHaveCount(4);
});
