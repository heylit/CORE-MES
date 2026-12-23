import { expect, tasmaOlc, test } from './ortak.ts';

// Denetim sayfasının Eksikler listesi (4881): sayfa bununla açılır, satır kaydın sayfasına götürür, hiçbir şey yazmaz.
test.describe('4881 Eksikler', () => {
  test.use({ hesap: 'ornek.kalite' });

  test('sayfa Eksikler ile açılır; belge seçimi listeyi daraltır; bölümler açılınca yatay taşmaz', async ({ page, ag, ac }) => {
    await ac('/denetim-hazirlik');
    await expect(page.getByRole('heading', { name: 'Denetçi bugün gelse' })).toBeVisible();
    await expect(page.getByText('okunamadı')).toHaveCount(0);
    for (const ad of ['Programdan görülemeyenler', 'Tamam olanlar']) await page.locator('summary', { hasText: ad }).click();
    await expect(page.getByText('Sorumlu: Kalite Yönetim')).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    const suzgec = page.getByRole('group', { name: 'Belge', exact: true });
    await suzgec.getByRole('button', { name: 'ISO 27001' }).click();
    await expect(page.getByText('Bilgi güvenliği riskleri ve uygulanabilirlik bildirgesi')).toBeVisible();
    await expect(page.getByText('Sahte ve şüpheli parça kontrolü')).toHaveCount(0);
    await suzgec.getByRole('button', { name: 'AS9100' }).click();
    await expect(page.getByText('Sahte ve şüpheli parça kontrolü')).toBeVisible();
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(ag.yazmalar).toEqual([]);
    expect(ag.hatalar).toEqual([]);
  });

  test('satırdaki sayfa düğmesi kaydın sayfasını açar', async ({ page, ag, ac }) => {
    await ac('/denetim-hazirlik');
    await expect(page.getByRole('heading', { name: 'Denetçi bugün gelse' })).toBeVisible();
    await page.getByRole('link', { name: /^Kalite sayfasını aç/ }).first().click();
    await expect(page).toHaveURL(/\/kalite-merkezi\//);
    expect(ag.yazmalar).toEqual([]);
  });
});
