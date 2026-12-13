import { expect, tasmaOlc, test } from './ortak.ts';

// 4088: Yeni talep formu ortak form düzeninde. Eksik gönderimde yalnız düğme çubuğu yapışır (telefonda %130 yazıda da alanı örtmez);
// dar ekranda kalem kartı "Kalem N" başlıklıdır, 600-1023 px arasında alanlar iki sütundur. Yazma gitmez.
test.use({ hesap: 'ornek.satinalma' });

test.describe('4088 Yeni talep formu', () => {
  test('eksik gönderim: hata alanın altında, özet akışta, yapışan çubuk kısa; kalem kartı düzeni', async ({ page, ag, ac }) => {
    await ac('/satin-alma/talepler?bolum=yeni');
    const genislik = page.viewportSize()?.width ?? 1280;
    // Telefonda %130 yazı: en kötü durumda çubuk yüksekliği ölçülür.
    if (genislik < 768) await page.evaluate(() => { document.documentElement.style.zoom = '1.3'; });
    const gonder = page.getByRole('button', { name: 'Talebi gönder' });
    await expect(gonder).toBeVisible({ timeout: 15_000 });
    await gonder.click();
    const ozet = page.getByRole('alert').filter({ hasText: 'Gönderilmedi' });
    await expect(ozet).toBeVisible();
    await expect(page.getByText('Miktarı girin.', { exact: true })).toBeVisible();
    const cubuk = page.locator('.tc-feylem');
    expect(await cubuk.evaluate((e) => getComputedStyle(e).position)).toBe('sticky');
    expect((await cubuk.boundingBox())?.height ?? 999).toBeLessThanOrEqual(120);
    expect(await ozet.evaluate((e) => e.closest('.tc-feylem') === null)).toBe(true);

    const satir = page.locator('.sa-talep-tablo tbody > tr[data-kalem="1"]');
    const ust = async (etiket: string) => (await satir.locator(`td[data-etiket="${etiket}"]`).boundingBox())?.y ?? -1;
    if (genislik < 1024) {
      await expect(satir.locator('th')).toHaveText('1');
      expect(await satir.locator('th').evaluate((e) => getComputedStyle(e, '::before').content)).toBe('"Kalem "');
      // Numara kendi satırında: malzeme hücresi numaranın altında başlar.
      expect(await ust('Malzeme')).toBeGreaterThan((await satir.locator('th').boundingBox())?.y ?? 0);
    }
    if (genislik >= 600 && genislik < 1024) expect(await ust('Birim')).toBe(await ust('Miktar'));
    if (genislik < 600) expect(await ust('Birim')).toBeGreaterThan(await ust('Miktar'));
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(ag.yazmalar).toEqual([]);
  });
});
