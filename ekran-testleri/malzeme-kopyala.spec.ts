import { expect, malzemeKartiAc, tasmaOlc, test } from './ortak.ts';

// 4364, 5369: Kopyala kartın menüsündedir; başlık satırı taşmaz, menü ve Düzenle ekrana sığar.
// Kopya sihirbazı açılır, kaydedilmez: örnek veri değişmez.
test.use({ hesap: 'ornek.yonetici' });

test('kart menüsünde Kopyala görünür, başlık taşmaz; kopya sihirbazı ERP kodunu boş açar', async ({ page, ag, ac }) => {
  await ac('/malzemeler');
  await page.getByRole('searchbox', { name: 'Katalogda ara' }).fill('ORNEK Flanş');
  await malzemeKartiAc(page, 'ORNEK Flanş');
  const sayfa = page.getByRole('region', { name: 'Malzeme sayfası' });
  await expect(sayfa).toBeVisible();
  const menu = sayfa.getByRole('button', { name: /diğer işlemler$/ });
  const genislik = page.viewportSize()!.width;
  for (const d of [menu, sayfa.getByRole('button', { name: 'Düzenle' })]) {
    const k = (await d.boundingBox())!;
    expect(k.x >= 0 && k.x + k.width <= genislik + 1, 'düğme ekrana sığar').toBe(true);
  }
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  await menu.click();
  await page.getByRole('menuitem', { name: 'Kopyala', exact: true }).click();
  await expect(page.getByText(/Kopya oluşturuldu; ERP kodu boş\./)).toHaveCount(1);
  await expect(page).toHaveURL(/\/malzemeler\/yeni/);
  expect(ag.hatalar).toEqual([]);
});
