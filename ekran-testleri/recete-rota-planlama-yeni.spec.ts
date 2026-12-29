import { expect, test } from './ortak.ts';

// Planlama ekranı (soru 199 b, 270 a; 658 b: plan modülünün sayfası, görünüm şeridi kabuğun ikinci menüsü). Ölçüt bugünkü çerçevedir: her görünümün testi parçasıyla gelir ve eski ekranda bugün çalışan
// davranışı yeni yolda sınar. İskelet yalnız kabuğu sınar; yer tutucu metnine bağlı değildir (görünüm kabın data-gorunum'undan okunur).
test.use({ hesap: 'ornek.yonetici' });

// Altı madde (5121, 5548): raporlar, ayarlar, plan verisi ve maliyetler Ayarlar ve raporlar'ın yerleridir.
const GORUNUMLER = ['Kokpit', 'Satış siparişleri', 'Malzeme', 'Kapasite', 'Ürün kapasite planı', 'Ayarlar ve raporlar'];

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
    await serit.getByRole('link', { name: /^Satış siparişleri/ }).click();
    await expect(page).toHaveURL(/\/plan\/siparisler$/);
    await expect(page.locator('[data-gorunum="siparisler"]')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });
});

// Parça yazarları kendi bölümlerini bu dosyada kendi test.describe('P<n> ...') bloğuna yazar (PARCA-SOZLESMESI.md).
