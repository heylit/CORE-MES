import { expect, tasmaOlc, test, yazi130 } from './ortak.ts';

// 5104 D8: sevkiyatın ilk sayfası Sevkiyat işleri; şeritte üç sekme, seyrek açılanlar "Diğer" menüsünde.
test.use({ hesap: 'ornek.yonetici' });

for (const yazi of [100, 130]) {
  test(`şerit, "Diğer" menüsü ve eski bağlantılar (yazı %${String(yazi)})`, async ({ page, ac }) => {
    if (yazi === 130) await yazi130(page);
    await ac('/sevkiyat');
    await expect(page).toHaveURL(/\/sevkiyat\/tum-isler$/);
    await expect(page.getByRole('heading', { name: 'Sevkiyat işleri', level: 2 })).toBeVisible();
    const serit = page.getByRole('navigation', { name: 'Sevkiyat menüsü' });
    if (await serit.isVisible()) await expect(serit.getByRole('link')).toHaveText(['Sevkiyat işleri', 'Hafta', 'Yükleme']);
    const diger = page.getByRole('button', { name: 'Diğer sevkiyat sayfaları' });
    await diger.click();
    await expect(page.getByRole('menuitem')).toHaveText(['Rota hesapla', 'Noktalar', 'Araçlar', 'Kontrol listesi']);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await page.getByRole('menuitem', { name: 'Araçlar' }).click();
    await expect(page).toHaveURL(/\/sevkiyat\/araclar$/);
    // Adres değişince eski sayfa bir an daha görünür; menü yeni sayfada açılır.
    const sayfada = (ad: string) => expect(page.getByRole('heading', { name: new RegExp(`^${ad}`), level: 2 })).toBeVisible();
    await sayfada('Araçlar');
    // Şeritte olmayan sayfaların arasında da aynı menüyle geçilir.
    for (const [ad, yol] of [['Noktalar', 'noktalar'], ['Kontrol listesi', 'kontrol-listesi'], ['Rota hesapla', 'tek-rota']] as const) {
      await diger.click();
      await page.getByRole('menuitem', { name: ad }).click();
      await expect(page).toHaveURL(new RegExp(`/sevkiyat/${yol}$`));
      await sayfada(ad);
      await expect(diger).toBeVisible();
      expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    }
    // Bildirimde ve kaydedilmiş bağlantıda kalan eski adres günün planını açar.
    await ac('/sevkiyat?tarih=2030-05-02');
    await expect(page).toHaveURL(/\/sevkiyat\/hafta\?tarih=2030-05-02$/);
    await expect(page.getByRole('button', { name: 'Gün', exact: true, pressed: true })).toBeVisible();
    await expect(diger).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  });
}
