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

// Sınır: kural yalnız telefon bloğundadır; dik tablet (768) ve geniş ekranda üst yuvalı kabukta menü sütunu durur, içerik menünün sağından başlar.
test.describe('geniş ve dik tablette menü sütunu', () => {
  for (const [en, boy] of [[768, 1024], [1280, 800]] as const) {
    test(`${String(en)} genişlikte üst yuvalı kabukta menü sütunu var`, async ({ page, ac }, bilgi) => {
      test.skip(bilgi.project.name !== 'g1280', 'genişliği test kurar');
      await page.setViewportSize({ width: en, height: boy });
      await ac('/uretim-terminali');
      const kabuk = page.locator('.tc-kabuk');
      await expect(kabuk).toHaveAttribute('data-ikinci-tek', '', { timeout: 15_000 });
      await kabuk.evaluate((k) => { k.setAttribute('data-ust-yuva', ''); });
      await expect(page.locator('.tc-kabuk-menu')).toBeVisible();
      await expect(async () => {
        const menu = await page.locator('.tc-kabuk-menu').boundingBox();
        const kutu = await page.locator('.tc-kabuk-icerik').boundingBox();
        expect(menu?.width ?? 0).toBeGreaterThan(0);
        expect(kutu?.x ?? 0).toBeGreaterThanOrEqual(Math.round((menu?.x ?? 0) + (menu?.width ?? 0)) - 1);
        expect(Math.round(kutu?.width ?? 0)).toBeLessThan(en);
      }).toPass({ timeout: 5_000 });
    });
  }
});
