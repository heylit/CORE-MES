import { expect, test } from './ortak.ts';

// Vardiya matrisi her boyda, Reçete ve Rota malzeme tablosu 360'ta sayfayı taşırmaz; gün hücreleri parmak boyundadır.
const tasma = () => document.documentElement.scrollWidth - document.documentElement.clientWidth;

for (const [yol, hucre] of [['/ik/vardiya', 'button.tc-vr-hucre'], ['/istasyonlar/vardiyalar', 'div.tc-vr-hucre']] as const) {
  test(`${yol} haftalık matris hiçbir boyda yana kaymaz, gün hücreleri 44 px boyda, haftalık toplam görünür`, async ({ page, ag, ac }) => {
    await ac(yol);
    const duzen = page.locator('.tc-vr-duzen');
    const hucreler = duzen.locator(hucre);
    await expect(hucreler.first()).toBeVisible();
    expect(await page.evaluate(tasma)).toBeLessThanOrEqual(0);
    expect(await duzen.evaluate((e) => e.parentElement!.scrollWidth - e.parentElement!.clientWidth)).toBeLessThanOrEqual(0);
    const boylar = await hucreler.evaluateAll((d) => d.map((e) => e.getBoundingClientRect().height));
    expect(Math.min(...boylar)).toBeGreaterThanOrEqual(44);
    const toplam = await duzen.locator('td.tc-vr-hafta').first().boundingBox();
    expect(toplam!.x).toBeGreaterThanOrEqual(0);
    expect(toplam!.x + toplam!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    // Sayfa taşması kırpılan etiketi göstermez: etiketin yazısı kendi kutusunda kalmalıdır.
    expect(await duzen.locator('.tc-vr-acik').evaluateAll((d) => d.filter((e) => e.scrollWidth > e.clientWidth || e.getBoundingClientRect().right > e.closest('td')!.getBoundingClientRect().right).length)).toBe(0);
    expect(ag.hatalar).toEqual([]);
  });
}

test('Telefon: Reçete ve Rota malzeme listesi sayfayı taşırmaz', async ({ page, ag, ac }) => {
  test.skip((page.viewportSize()?.width ?? 0) >= 768, 'yalnız telefon genişliği');
  await ac('/recete-rota/items');
  await expect(page.locator('.tc-rr2-kaydir').first()).toBeAttached();
  expect(await page.evaluate(tasma)).toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});
