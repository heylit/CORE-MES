import { expect, malzemeKartiAc, tasmaOlc, test } from './ortak.ts';

// 4364: kart başlığında Kopyala; telefonda yalnız simge kalır (adı erişilebilir adda), başlık satırı taşmaz, Düzenle görünür.
// Kopya sihirbazı açılır, kaydedilmez: örnek veri değişmez.
test.use({ hesap: 'ornek.yonetici' });

test('kart başlığında Kopyala görünür, başlık taşmaz; kopya sihirbazı ERP kodunu boş açar', async ({ page, ag, ac }) => {
  await ac('/malzemeler');
  await page.getByRole('searchbox', { name: 'Katalogda ara' }).fill('ORNEK Flanş');
  await malzemeKartiAc(page, 'ORNEK Flanş');
  const sayfa = page.getByRole('region', { name: 'Malzeme sayfası' });
  await expect(sayfa).toBeVisible();
  const kopyala = sayfa.getByRole('button', { name: 'Kopyala', exact: true });
  await expect(kopyala).toBeVisible();
  const genislik = page.viewportSize()!.width;
  const metin = kopyala.locator('.tc-ms-kopyala-metin');
  if (genislik < 768) expect((await metin.boundingBox())?.width ?? 0, 'telefonda yalnız simge').toBeLessThanOrEqual(1);
  else await expect(metin).toBeVisible();
  for (const d of [kopyala, sayfa.getByRole('button', { name: 'Düzenle' })]) {
    const k = (await d.boundingBox())!;
    expect(k.x >= 0 && k.x + k.width <= genislik + 1, 'düğme ekrana sığar').toBe(true);
  }
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  await kopyala.click();
  await expect(page.getByText(/Kopya oluşturuldu; ERP kodu boş\./)).toHaveCount(1);
  await expect(page).toHaveURL(/\/malzemeler\/yeni/);
  expect(ag.hatalar).toEqual([]);
});
