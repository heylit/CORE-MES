import type { Page } from '@playwright/test';
import { expect, test } from './ortak.ts';

// 5237: listede yapılan arama Geri dönünce, yenileyince ve kayıt açıp kapatınca durur; geçmişe tuş başına adım eklenmez.
test.use({ hesap: 'ornek.yonetici' });

const kutu = (page: Page, ad?: string) => (ad === undefined ? page.locator('main input[type=search]').filter({ visible: true }).first()
  : page.locator('main').getByRole('searchbox', { name: ad, exact: true }));
// Uygulama içi geçiş: menü dar ekranda kapalıdır, geçiş yönlendiricinin duyduğu olayla yapılır.
const gec = (page: Page, yol: string) => page.evaluate((y) => {
  const durum = { usr: null, key: 'orn', idx: ((history.state as { idx?: number } | null)?.idx ?? 0) + 1 };
  history.pushState(durum, '', y);
  dispatchEvent(new PopStateEvent('popstate', { state: durum }));
}, yol);

const SAYFALAR: [string, string?][] = [
  ['/durus-nedenleri'], ['/istasyonlar'], ['/kalite-merkezi/cihazlar'], ['/kalite-merkezi'], ['/kalite-merkezi/kayitlar'], ['/proses'], ['/personel'], ['/recete-rota/sureler'], ['/sevkiyat/tum-isler'], ['/geometri/talimat'],
  // Satın Alma'da sayfanın üstünde ayrıca merkezin kendi araması durur; listeninki adıyla seçilir.
  ['/satin-alma/talepler', 'Ara'], ['/satin-alma/teklifler', 'Tekliflerde ara'], ['/satin-alma/siparisler', 'Siparişlerde ara'],
  ['/satin-alma/malzemeler', 'Malzeme ara'], ['/satin-alma/tedarikciler', 'Tedarikçi ara'],
];
for (const [yol, ad] of SAYFALAR) {
  test(`arama Geri ve yenilemeyle durur: ${yol}`, async ({ page, ac }) => {
    await ac('/profil');
    await gec(page, yol);
    await kutu(page, ad).click();
    await page.keyboard.type('ORN', { delay: 20 });
    await expect(page).toHaveURL(/[?&]ara=ORN/);
    await gec(page, '/profil');
    await expect(page).toHaveURL(/\/profil/);
    await page.goBack();
    await expect(kutu(page, ad)).toHaveValue('ORN');
    await page.reload();
    await expect(kutu(page, ad)).toHaveValue('ORN');
    await page.goBack();
    await expect(page).toHaveURL(/\/profil/);
  });
}

test('arama yazılıyken sekme değişir ve arama boşalır', async ({ page, ac }) => {
  await ac('/istasyonlar/personel');
  await kutu(page).fill('ORN');
  await expect(page).toHaveURL(/[?&]ara=ORN/);
  await page.getByRole('tab', { name: 'Ekipler', exact: true }).click();
  await expect(page).toHaveURL(/personel\?sekme=ekipler$/);
  await expect(kutu(page)).toHaveValue('');
});

// Satın Alma'nın bazı pencereleri ortak pencere değildir; aynı soruyu sorarlar.
test("Satın Alma: Kataloğa ekle'de yazılan sorulmadan silinmez", async ({ page, ac }) => {
  await ac('/profil');
  await gec(page, '/satin-alma/malzemeler');
  await page.getByRole('button', { name: 'Kataloğa ekle' }).first().click();
  const pencere = page.getByRole('dialog', { name: 'Kataloğa ekle' });
  const soru = page.getByRole('dialog', { name: 'Yazdıklarınız kaydedilmedi' });
  await pencere.getByLabel('Not').fill('ORN not');
  await page.keyboard.press('Escape');
  await soru.getByRole('button', { name: 'Yazmaya dön' }).click();
  await expect(soru).toHaveCount(0);
  await expect(pencere.getByLabel('Not')).toHaveValue('ORN not');
  await page.goBack();
  await page.getByRole('dialog', { name: 'Kaydedilmemiş değişiklik var' }).getByRole('button', { name: 'Burada kal' }).click();
  await expect(pencere.getByLabel('Not')).toHaveValue('ORN not');
  await pencere.getByRole('button', { name: 'Kapat', exact: true }).click();
  await soru.getByRole('button', { name: 'Kaydetmeden çık' }).click();
  await expect(pencere).toHaveCount(0);
  await expect(page).toHaveURL(/\/satin-alma\/malzemeler$/);
});
