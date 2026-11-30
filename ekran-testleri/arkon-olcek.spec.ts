import { expect, test } from './ortak.ts';

// 3944 (3934 b): Arkon ekranı ölçeklenmez; yazı tasarım değişkenlerinin boyutundadır.
// 3935 a: telefonda pano özet kutuları tek şeritte yana kayar, tablo ilk ekrana yaklaşır; bant rozeti kesilmez.
test('Arkon ölçeklenmez: kök zoom 1, tablo yazısı tasarım boyutunda', async ({ page, ac }) => {
  await ac('/arkon/pano');
  const tablo = page.getByRole('table', { name: 'İstasyonlar' });
  await expect(tablo).toBeVisible({ timeout: 20_000 });
  const kok = await page.locator('.tc-ay').first().evaluate((e) => ({
    zoom: getComputedStyle(e).zoom,
    olcek: getComputedStyle(e).getPropertyValue('--tc-ay-olcek').trim(),
  }));
  expect(kok).toEqual({ zoom: '1', olcek: '' });
  const yazi = await tablo.locator('td').first().evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
  expect(yazi).toBeGreaterThanOrEqual(12);
});

for (const oran of [1, 1.3]) {
  test(`Pano telefonda: özet tek şerit, rozet kesilmez (yazı ${String(oran * 100)}%)`, async ({ page, ac }) => {
    const en = page.viewportSize()?.width ?? 0;
    test.skip(en >= 768, 'yalnız telefon genişliği');
    await ac('/arkon/pano');
    await expect(page.getByRole('table', { name: 'İstasyonlar' })).toBeVisible({ timeout: 20_000 });
    if (oran !== 1) {
      await page.evaluate((o) => {
        const k = document.documentElement.style;
        for (const [ad, px] of [['--yazi-xs', 12], ['--yazi-s', 14], ['--yazi-m', 16], ['--yazi-l', 18]] as const) k.setProperty(ad, `${String(px * o)}px`);
      }, oran);
    }
    const serit = page.getByRole('group', { name: 'Vardiya özeti' });
    const ustler = await serit.evaluate((e) => [...e.children].map((c) => Math.round(c.getBoundingClientRect().top)));
    expect(ustler.length).toBeGreaterThan(1);
    expect(new Set(ustler).size, 'özet kutuları tek satır').toBe(1);
    const kayar = await serit.evaluate((e) => getComputedStyle(e).overflowX);
    expect(kayar).toBe('auto');
    const rozet = await page.locator('.tc-ay-bant .tc-ay-rozet').evaluate((e) => e.scrollWidth - e.clientWidth);
    expect(rozet, 'rozet kesilmez').toBeLessThanOrEqual(0);
    await expect(page.locator('.tc-ay-bant').getByRole('heading', { name: 'Fabrika panosu' })).toBeVisible();
    // Belge yatay taşmaz.
    const tasma = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(tasma).toBeLessThanOrEqual(0);
  });
}
