import type { Page } from '@playwright/test';
import { expect, test } from './ortak.ts';

// 5237: listede yapılan arama Geri dönünce, yenileyince ve kayıt açıp kapatınca durur; geçmişe tuş başına adım eklenmez.
test.use({ hesap: 'ornek.yonetici' });

const kutu = (page: Page) => page.locator('main input[type=search]').filter({ visible: true }).first();
// Uygulama içi geçiş: menü dar ekranda kapalıdır, geçiş yönlendiricinin duyduğu olayla yapılır.
const gec = (page: Page, yol: string) => page.evaluate((y) => {
  const durum = { usr: null, key: 'orn', idx: ((history.state as { idx?: number } | null)?.idx ?? 0) + 1 };
  history.pushState(durum, '', y);
  dispatchEvent(new PopStateEvent('popstate', { state: durum }));
}, yol);

for (const yol of ['/durus-nedenleri', '/istasyonlar', '/kalibrasyon', '/kalite-merkezi/muayeneler', '/proses', '/personel']) {
  test(`arama Geri ve yenilemeyle durur: ${yol}`, async ({ page, ac }) => {
    await ac('/profil');
    await gec(page, yol);
    await kutu(page).click();
    await page.keyboard.type('ORN', { delay: 20 });
    await expect(page).toHaveURL(/[?&]ara=ORN/);
    await gec(page, '/profil');
    await expect(page).toHaveURL(/\/profil/);
    await page.goBack();
    await expect(kutu(page)).toHaveValue('ORN');
    await page.reload();
    await expect(kutu(page)).toHaveValue('ORN');
    await page.goBack();
    await expect(page).toHaveURL(/\/profil/);
  });
}
