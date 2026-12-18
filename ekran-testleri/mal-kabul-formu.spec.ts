import { expect, tasmaOlc, test } from './ortak.ts';

// 4094: Yeni mal kabul formu ortak form düzeninde. Bölüm başlıkları sade (4579: numarasız; ambalaj, parti ve sertifika açılır bölümde; 4601: sipariş araması Kalemler'de), kalem başlığı okunur (soluk küçük yazı değil),
// sertifika için düğme; 1024 altında belge alanları alt alta değil yarım/tam, telefonda %130 yazıda taşma yok. Yazma gitmez.
test.use({ hesap: 'ornek.depo' });

test.describe('4094 Mal kabul formu', () => {
  test('bölümler, kalem başlığı, sertifika düğmesi ve yerleşim', async ({ page, ag, ac }) => {
    await ac('/stok/mal-kabul');
    const genislik = page.viewportSize()?.width ?? 1280;
    if (genislik < 768) await page.evaluate(() => { document.documentElement.style.zoom = '1.3'; });
    const form = page.locator('form.tc-stok-mk-form');
    await expect(form).toBeVisible({ timeout: 15_000 });
    await expect(form.locator('section.tc-fbolum > header h3')).toHaveText(['İrsaliye', 'Kalemler']);
    // 4601: satın alma kabulü arama kutusuyla başlar; elle kalem siparişsiz türdedir.
    await expect(form.getByLabel('Sipariş ya da malzeme ara')).toBeVisible();
    await form.getByLabel('Tür', { exact: true }).selectOption('diger');
    const legend = form.locator('fieldset.tc-stok-satir > legend').first();
    await expect(legend).toHaveText('Kalem 1');
    expect(await legend.evaluate((e) => getComputedStyle(e).fontWeight)).toBe('700');
    const ayrinti = form.locator('details.tc-stok-mk-ayrinti').first();
    await expect(ayrinti).not.toHaveAttribute('open');
    const sertifika = form.locator('.tc-alan', { hasText: 'Sertifika dosyası' });
    await expect(sertifika).toBeHidden();
    await ayrinti.locator('summary').click();
    await expect(sertifika.getByRole('button', { name: 'Dosya seç' })).toBeVisible();
    await expect(sertifika.locator('input[type=file]')).toBeHidden();
    const ust = async (ad: string) => (await form.getByLabel(ad, { exact: true }).boundingBox())?.y ?? -1;
    if (genislik >= 1024) {
      expect(await ust('İrsaliye no')).toBe(await ust('Tür'));
      expect(await ust('İrsaliye tarihi')).toBe(await ust('Tür'));
    }
    if (genislik < 768) expect(await ust('İrsaliye no')).toBeGreaterThan(await ust('Tür'));
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(ag.yazmalar).toEqual([]);
  });
});
