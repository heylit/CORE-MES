import { expect, kesilenBasliklar, tasmaOlc, test } from './ortak.ts';

// 4455 (B Pano): Onaylar ve Vekaletler ayrı sayfa; 360, 768 ve 1280'de. Bekleyen tablo gerçek uçtan gelir (örnek veride onay
// görevleri olabilir ya da olmayabilir: iki hal de ölçülür). Satıra basınca kaydın onay ekranı açılır. Yazma gitmez.
test.use({ hesap: 'ornek.yonetici' });

test.describe('4455 Onaylar ve Vekaletler', () => {
  test('Bekleyen: ikinci menü, pano ve tablo; satır kaydın ekranını açar; taşma ve kesilen başlık yok', async ({ page, ag, ac }) => {
    await ac('/onaylar');
    await expect(page.getByRole('heading', { name: 'Bekleyen onaylar' }).first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('link', { name: /Onay geçmişi/ }).first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Vekaletlerim' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Son kararlar' })).toBeVisible();
    const bos = page.getByText('Bekleyen onayın yok.');
    const kutular = page.getByRole('group', { name: 'Modüllere göre bekleyen' });
    await expect(bos.or(kutular)).toBeVisible();
    expect(await tasmaOlc(page)).toEqual({ belge: 0, cerceve: null });
    expect(await kesilenBasliklar(page)).toEqual([]);
    expect(ag.yazmalar).toEqual([]);
    if (await kutular.isVisible()) {
      await page.locator('.tc-onay-kayit b').first().click();
      await expect(page).not.toHaveURL(/\/onaylar$/);
    }
  });

  test('Geçmiş: dönem çipleri; Tümü gün sınırı göndermez', async ({ page, ac }) => {
    const istekler: string[] = [];
    page.on('request', (r) => { if (r.url().includes('/api/bildirimler/onaylar?')) istekler.push(new URL(r.url()).search); });
    await ac('/onaylar/gecmis');
    await expect(page.getByRole('button', { name: 'Son 30 gün' })).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Tümü' }).first().click();
    await expect.poll(() => istekler).toContain('?durum=gecmis');
    expect(await tasmaOlc(page)).toEqual({ belge: 0, cerceve: null });
  });
});

test.describe('4455 Onaylar ve Vekaletler, onay yetkisiz', () => {
  test.use({ hesap: 'ornek.depo' });
  test('menüde sayfa yok; adresle açınca yetki yok', async ({ page, ac }) => {
    await ac('/onaylar');
    await expect(page.getByText('Bu sayfayı görme yetkiniz yok.')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('link', { name: 'Onaylar ve Vekaletler' })).toHaveCount(0);
  });
});
