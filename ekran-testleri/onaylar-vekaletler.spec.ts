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
      // Telefonda kısa kaydın başlığı (5238), geniş ekranda Kayıt hücresi.
      await page.locator('.tc-onay-kayit b, .tc-kisa-baslik').first().click();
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

// 4674 a: onay sayfası olmayan rol yalnız İmza yetkileri maddesini görür; öteki maddeler adresle de açılmaz.
test.describe('4455 Onaylar ve Vekaletler, onay yetkisiz', () => {
  test.use({ hesap: 'ornek.depo' });
  test('kök adres İmza yetkileri\'ni açar, başka madde yok; onay geçmişi adresle açılınca yetki yok; taşma yok', async ({ page, ag, ac }) => {
    await ac('/onaylar');
    await expect(page).toHaveURL(/\/onaylar\/imza-yetkileri$/, { timeout: 15_000 });
    await expect(page.getByRole('link', { name: 'İmza yetkileri' }).first()).toBeVisible();
    for (const madde of [/Bekleyen onaylar/, /Onay geçmişi/, /^Vekaletler$/]) await expect(page.getByRole('link', { name: madde })).toHaveCount(0);
    expect(await tasmaOlc(page)).toEqual({ belge: 0, cerceve: null });
    await ac('/onaylar/gecmis');
    await expect(page.getByText('Bu bölümü görme yetkiniz yok.')).toBeVisible({ timeout: 15_000 });
    expect(ag.yazmalar).toEqual([]);
  });
});
