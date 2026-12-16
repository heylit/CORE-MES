import { acilisCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { expect, kesilenBasliklar, tasmaOlc, test } from './ortak.ts';
import { AYARLAR, TALEPLER, TEDARIKCILER } from './satin-alma-siparisler-4418.veri.ts';

// 4418: sade Siparişler 360, 768 ve 1280'de: Durum araç satırında sayılı çipler (4547), sayı kartı ve sekme yok, taşma yok.
// Açılış cevabı sentetiktir (ORN-) ve sözleşmeye karşı doğrulanır; yazma uçları çağrılmaz.
test.use({ hesap: 'ornek.satinalma' });
const acilis = () => acilisCevabi.parse({
  kullanici: { id: 2, ad: 'Örnek Kullanıcı' }, talepler: TALEPLER, tedarikciler: TEDARIKCILER, firmaKartlari: [], katalog: [], ayarlar: AYARLAR,
});

test.describe('4418 Siparişler sade liste', () => {
  test('Durum seçimi sayılı; Tümü seçilince teslim alınan da listede; taşma ve kesilen başlık yok', async ({ page, ac }) => {
    await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: acilis() }));
    await ac('/satin-alma/siparisler');
    const durum = page.getByRole('group', { name: 'Durum' });
    await expect(durum).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('SP-ORN-0105', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('SP-ORN-0107', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('tablist', { name: 'Sipariş durumu' })).toHaveCount(0);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    // Telefonda sayfa başlığı alt sekmelerin altında yalnız ekran okuyucuya kalır (1 piksel, kabuğun kalıbı); kesik sayılmaz.
    expect((await kesilenBasliklar(page)).filter((b) => b !== 'Siparişler')).toEqual([]);

    await durum.getByRole('button', { name: /^Tümü \d/ }).click();
    await expect(page.getByText('SP-ORN-0107', { exact: true }).first()).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  });

  test('D8 Yeni sipariş: başlıktaki düğme pencere açar (onaylı karar yoksa söyler); taşma yok', async ({ page, ac }) => {
    await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: acilis() }));
    await ac('/satin-alma/siparisler');
    await page.getByRole('button', { name: 'Yeni sipariş' }).click();
    const p = page.getByRole('dialog', { name: 'Yeni sipariş' });
    await expect(p.getByRole('combobox', { name: /Onaylanmış karar/ })).toBeVisible();
    await expect(p.getByText(/Siparişi bekleyen onaylı karar yok/)).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  });
});

test.describe('4418 D8 Siparişler: yazma yetkisi olmayan', () => {
  test.use({ hesap: 'ornek.planlama' });
  test('Yeni sipariş düğmesi yok', async ({ page, ac }) => {
    await page.route('**/api/satin-alma-acilis', (r) => r.fulfill({ json: acilis() }));
    await ac('/satin-alma/siparisler');
    await expect(page.getByRole('group', { name: 'Durum' })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('button', { name: 'Yeni sipariş' })).toHaveCount(0);
  });
});
