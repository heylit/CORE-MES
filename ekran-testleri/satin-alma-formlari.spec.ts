import { expect, tasmaOlc, test } from './ortak.ts';

// 4093: satın alma pencere formları ortak form düzeninde. Vazgeç solda, Kaydet sağda; eksik gönderimde hata alanın altında ve ekranda
// görünür (telefonda %130 yazıda da), imleç o alanda. Yazma gitmez.
test.use({ hesap: 'ornek.satinalma' });

test.describe('4093 Satın alma formları', () => {
  test('Fiyat gir: düğme sırası, hata alanın altında ve görünür, ilk bölüm çizgisiz', async ({ page, ag, ac }) => {
    await ac('/satin-alma/malzemeler?bolum=kg');
    const genislik = page.viewportSize()?.width ?? 1280;
    if (genislik < 768) await page.evaluate(() => { document.documentElement.style.zoom = '1.3'; });
    const ac2 = page.getByRole('button', { name: 'Fiyat gir', exact: true }).first();
    await expect(ac2).toBeVisible({ timeout: 15_000 });
    // Başlıktaki "Fiyat gir" liste gelmeden de basılabilir; o an açılan pencerede kalite seçimi boş kalır ve ilk hatalı alan o
    // olur. Bu test fiyat alanının hatasını ölçer: pencere liste geldikten sonra açılır.
    await expect(page.getByRole('button', { name: /: Fiyat gir$/ }).first()).toBeVisible({ timeout: 15_000 });
    await ac2.click();
    const pencere = page.getByRole('dialog');
    const dugmeler = pencere.locator('footer button');
    await expect(dugmeler).toHaveText(['Vazgeç', 'Kaydet']);
    const [vazgec, kaydet] = [await dugmeler.nth(0).boundingBox(), await dugmeler.nth(1).boundingBox()];
    expect(kaydet!.x).toBeGreaterThan(vazgec!.x);
    await dugmeler.nth(1).click();
    const fiyat = pencere.getByLabel(/Kg fiyatı/);
    await expect(fiyat).toHaveAttribute('aria-invalid', 'true');
    await expect(fiyat).toBeFocused();
    const ileti = pencere.getByText('Kg fiyatını sıfırdan büyük sayı olarak yazın.', { exact: true });
    await expect(ileti).toBeInViewport();
    // İleti alanın hemen altında: arada başka alan yok.
    const [alan, alt] = [await fiyat.boundingBox(), await ileti.boundingBox()];
    expect(alt!.y).toBeGreaterThanOrEqual(alan!.y + alan!.height - 1);
    expect(alt!.y - (alan!.y + alan!.height)).toBeLessThan(40);
    expect(await pencere.locator('.tc-fbolum').first().evaluate((e) => getComputedStyle(e).borderTopWidth)).toBe('0px');
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    expect(ag.yazmalar).toEqual([]);
  });
});
