import { expect, test } from './ortak.ts';

// Telefonda üst yuvaya şerit konunca (data-ust-yuva) tek maddelik ikinci menülü sayfada geniş ekranın menü sütunu açılmaz: içerik ekranın tam enindedir.
// Üretim Terminali tek maddelik ikinci menü taşır; yuva işareti kabuğun kendi özniteliğidir, şerit konmuş hali taklit edilir. Yazma gitmez.
test.use({ hesap: 'ornek.operator1' });

test('telefonda üst yuvalı kabukta içerik tam en, menü sütunu yok', async ({ page, ac }, bilgi) => {
  test.skip(bilgi.project.name !== 'g1280', 'genişliği test kurar');
  await page.setViewportSize({ width: 360, height: 780 });
  await ac('/uretim-terminali');
  const kabuk = page.locator('.tc-kabuk');
  await expect(kabuk).toHaveAttribute('data-ikinci-tek', '', { timeout: 15_000 });
  await kabuk.evaluate((k) => { k.setAttribute('data-ust-yuva', ''); });
  const icerik = page.locator('.tc-kabuk-icerik');
  await expect(async () => {
    const kutu = await icerik.boundingBox();
    expect(kutu?.x).toBe(0);
    expect(Math.round(kutu?.width ?? 0)).toBe(360);
  }).toPass({ timeout: 5_000 });
  await expect(page.locator('.tc-kabuk-menu')).toBeHidden();
});
