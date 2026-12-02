import { expect, tasmaOlc, test } from './ortak.ts';

// Ortak Dosyalar ağacı: klasör adı müşteri kodu ya da sipariş no ile başlar, ayırt eden kısım sondadır. Dar sütunda ad
// üç noktayla kesilirse yalnız kod okunur; ad satıra sarılıp tamamı görünür kalmalı (360, 768, 1280).
test.describe('ortak dosyalar, ağaçta uzun klasör adı', () => {
  test('uzun ad kesilmez, satıra sarılır; sayfa yatay taşmaz', async ({ page, ac }, bilgi) => {
    const ad = `120.01.01.X99 ORN-UZUN ADLI ÖRNEK MAKİNE SANAYİ VE TİCARET ANONİM ŞİRKETİ ${bilgi.project.name}`;
    await ac('/ortak-dosyalar');
    const agacAc = page.getByRole('button', { name: 'Klasörler ve listeler', exact: true });
    const agac = page.getByRole('navigation', { name: 'Klasör ağacı' });
    await expect(agacAc.or(agac).filter({ visible: true })).toBeVisible();
    if (await agacAc.isVisible()) await agacAc.click();
    await expect(agac).toBeVisible();
    const klasor = agac.getByRole('button', { name: ad, exact: true });
    if (await klasor.count() === 0) {
      await page.getByRole('button', { name: 'Üst düzeyde klasör aç' }).click();
      await page.getByLabel('Klasör adı').fill(ad);
      await page.getByRole('dialog').getByRole('button', { name: 'Aç', exact: true }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      if (await agacAc.isVisible() && !(await agac.isVisible())) await agacAc.click();
    }
    const yazi = agac.getByRole('button', { name: ad, exact: true }).locator('.tc-od-klasor-ad');
    await expect(yazi).toBeVisible();
    const olcu = await yazi.evaluate((el) => {
      const satir = parseFloat(getComputedStyle(el).lineHeight);
      return { kesik: el.scrollWidth - el.clientWidth, yukseklik: el.getBoundingClientRect().height, satir };
    });
    expect(olcu.kesik, 'klasör adı yatayda kesiliyor').toBeLessThanOrEqual(0);
    expect(olcu.yukseklik, 'uzun klasör adı tek satıra sıkışmış').toBeGreaterThan(olcu.satir * 1.5);
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  });
});
