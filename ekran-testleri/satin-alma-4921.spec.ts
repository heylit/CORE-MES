import { expect, tasmaOlc, test } from './ortak.ts';

// 4921: gerçek sunucuyla. Muhasebe talep listesini okuyamaz (uç 403 verir): menüde görmez, Satın Alma Siparişler'de açılır, adresle
// gelirse nedenini okur ve Siparişler'e geçer. Dolu talep formu yanlışlıkla kapanmaz.
test.describe('4921 muhasebe', () => {
  test.use({ hesap: 'ornek.muhasebe' });

  test('Satın Alma Siparişler\'de açılır, menüde Talepler yok; Talepler adresi nedenini söyler ve liste ucunu çağırmaz', async ({ page, ac }) => {
    const istenen: string[] = [];
    page.on('request', (r) => { if (r.url().includes('/api/satin-alma-taleplerim')) istenen.push(r.url()); });
    await ac('/satin-alma');
    await expect(page).toHaveURL(/\/satin-alma\/siparisler$/);
    await expect(page.locator('a[href="/satin-alma/siparisler"]').first()).toBeAttached({ timeout: 15_000 });
    await expect(page.locator('a[href="/satin-alma/talepler"]')).toHaveCount(0);
    await ac('/satin-alma/talepler');
    await expect(page.getByRole('heading', { name: 'Yetkiniz yok' })).toBeVisible({ timeout: 15_000 });
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(istenen).toEqual([]);
    await page.getByRole('link', { name: 'Siparişleri aç' }).click();
    await expect(page).toHaveURL(/\/satin-alma\/siparisler$/);
    // Mini panonun kutucuğu: durum süzgeci uygulanır ve adresten düşer (aynı kutucuğa yeniden basılınca yeniden uygulanır).
    await ac('/satin-alma/siparisler?durum=geciken');
    await expect(page.getByRole('group', { name: 'Durum' }).getByRole('button', { name: /^Geciken/ })).toHaveAttribute('aria-pressed', 'true', { timeout: 15_000 });
    await expect(page).toHaveURL(/\/satin-alma\/siparisler$/);
  });
});

test.describe('4921 talep formu', () => {
  test.use({ hesap: 'ornek.satinalma' });

  test('dolu form Escape ile kapanmaz, sorar; Vazgeç yazılanı korur, "Kaydetmeden çık" kapatır; boş form sormaz', async ({ page, ag, ac }) => {
    await ac('/satin-alma/talepler?bolum=yeni');
    const miktar = page.getByLabel(/^Miktar/);
    await expect(miktar).toBeVisible({ timeout: 15_000 });
    await miktar.fill('7');
    await page.keyboard.press('Escape');
    const soru = page.getByRole('dialog', { name: 'Kaydedilmemiş değişiklikler' });
    await expect(soru).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await soru.getByRole('button', { name: 'Vazgeç' }).click();
    await expect(soru).toBeHidden();
    await expect(miktar).toHaveValue('7');
    await page.keyboard.press('Escape');
    await soru.getByRole('button', { name: 'Kaydetmeden çık' }).click();
    await expect(miktar).toBeHidden();
    await ac('/satin-alma/talepler?bolum=yeni');
    await expect(miktar).toBeVisible({ timeout: 15_000 });
    await page.keyboard.press('Escape');
    await expect(miktar).toBeHidden();
    await expect(soru).toBeHidden();
    expect(ag.yazmalar).toEqual([]);
  });
});
