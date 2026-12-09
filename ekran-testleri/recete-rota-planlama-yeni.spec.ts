import { expect, test } from './ortak.ts';

// Planlama ekranı (soru 199 b, 270 a; 658 b: plan modülünün sayfası, görünüm şeridi kabuğun ikinci menüsü). Ölçüt bugünkü çerçevedir: her görünümün testi parçasıyla gelir ve eski ekranda bugün çalışan
// davranışı yeni yolda sınar. İskelet yalnız kabuğu sınar; yer tutucu metnine bağlı değildir (görünüm kabın data-gorunum'undan okunur).
test.use({ hesap: 'ornek.yonetici' });

// Şeridin son dört maddesi görünüm değil, ayrı sayfalardır: salt okunur raporlar (782, 1478, 2151) ve motor ayarları (811), menünün ikinci grubu.
// 4246: aynı işi gören eski sayfalar sekmeli maddelerdir (Siparişler, Malzeme, Kapasite, Maliyet).
const GORUNUMLER = ['Kokpit', 'Siparişler', 'Malzeme', 'Kapasite', 'Maliyet', 'Raporlar', 'Plan verisi', 'Ayarlar'];

test.describe('iskelet', () => {
  test('Motor menüde değildir; adresi açılır ve menüde Kokpit etkin görünür (4246)', async ({ page, ac }) => {
    await ac('/plan/plan');
    await expect(page.locator('[data-gorunum="plan"]')).toBeVisible();
    const serit = page.getByRole('navigation', { name: 'Planlama menüsü' });
    await expect(serit.getByRole('link', { name: /^Motor/ })).toHaveCount(0);
    await expect(serit.getByRole('link', { name: /^Kokpit/ })).toHaveAttribute('aria-current', 'page');
  });

  test('görünüm şeridi tam, her görünüm adresiyle açılır, sayfa yatay taşmaz', async ({ page, ac }) => {
    await ac('/plan');
    await expect(page).toHaveURL(/\/plan$/);
    const serit = page.getByRole('navigation', { name: 'Planlama menüsü' });
    await expect(serit.getByRole('link')).toHaveText(GORUNUMLER.map((g) => new RegExp(`^${g}`)));
    await serit.getByRole('link', { name: /^Siparişler/ }).click();
    await page.getByRole('tablist', { name: 'Siparişler bölümleri' }).getByRole('tab', { name: /Sevk takvimi/ }).click();
    await expect(page).toHaveURL(/\/plan\/siparisler\?bolum=sevkiyat$/);
    await expect(page.locator('[data-gorunum="sevkiyat"]')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });
});

// Parça yazarları kendi bölümlerini bu dosyada kendi test.describe('P<n> ...') bloğuna yazar (PARCA-SOZLESMESI.md).

// Düzen (kart #517): sade sayfalar eskideki gibi görünüm alanının kenarından içeride durur (1280'de 24px, dar ekranda 16px).
test.describe('düzen', () => {
  test('sade sayfa görünüm alanının kenarından içeride, sayfa yatay taşmaz', async ({ page, ac }) => {
    await ac('/plan/sevkiyat');
    // Sevk takvimi Siparişler'in sekmesidir (4246): sayfa sekme kabuğunun içindedir, pay görünüm alanından ölçülür.
    const kok = page.locator('[data-gorunum="sevkiyat"] .tc-py-gorunum .tc-pyv').first();
    await expect(kok).toBeVisible();
    const pay = await kok.evaluate((e) => e.getBoundingClientRect().left - (e.closest('.tc-py-gorunum')?.getBoundingClientRect().left ?? 0));
    const genis = page.viewportSize()?.width ?? 0;
    expect(pay).toBe(genis < 768 ? 16 : 24);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });
});
