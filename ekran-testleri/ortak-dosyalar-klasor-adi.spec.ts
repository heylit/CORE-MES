import { expect, tasmaOlc, test } from './ortak.ts';
import { agaciGoster, klasoruAc } from './ortak-dosyalar-klasor.ts';

// Ortak Dosyalar ağacı: klasör adı müşteri kodu ya da sipariş no ile başlar, ayırt eden kısım sondadır. Dar sütunda ad
// üç noktayla kesilirse yalnız kod okunur; ad satıra sarılıp tamamı görünür kalmalı (360, 768, 1280).
test.describe('ortak dosyalar, ağaçta uzun klasör adı', () => {
  test('uzun ad kesilmez, satıra sarılır; sayfa yatay taşmaz', async ({ page, ac }, bilgi) => {
    const ad = `120.01.01.X99 ORN-UZUN ADLI ÖRNEK MAKİNE SANAYİ VE TİCARET ANONİM ŞİRKETİ ${bilgi.project.name}`;
    await klasoruAc(page, ac, ad);
    await agaciGoster(page);
    const agac = page.getByRole('navigation', { name: 'Klasör ağacı' });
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
