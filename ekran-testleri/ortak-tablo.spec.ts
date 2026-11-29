import { expect, test } from './ortak.ts';

// Kart kipinde (dar ekran) yalnız eylem sütunu olan satır odakta sola kayar ve eylemi açar; eylemsiz satırda kayma,
// girdiye yazarken satırı yerinden oynatır ve kart kenarını keser.
test.use({ hesap: 'ornek.yonetici' });

test('kart kipinde eylemsiz satır odakta kaymaz', async ({ page, ag, ac }) => {
  test.skip((page.viewportSize()?.width ?? 0) >= 768, 'kart kipi dar ekrandadır');
  // 3911 b: Stok Merkezi listeleri telefonda da tablo; kart kipi seçim kutulu Veri temizleme listesinde denenir.
  await page.route('**/api/veri-temizleme/adaylar**', (r) => r.fulfill({ json: {
    adaylar: [
      { kimlik: 12, no: 'ORN-UE-0012', ad: 'ORN parça', acan: 'ORN Kişi', acilis: '2026-11-03T08:00:00.000Z', durum: 'acik', isaretli: true },
      { kimlik: 15, no: 'ORN-UE-0015', ad: 'ORN parça', acan: 'ORN Kişi', acilis: '2026-11-10T08:00:00.000Z', durum: 'acik', isaretli: false },
    ],
    toplam: 2, kisiler: [{ id: 1, ad: 'ORN Kişi' }],
  } }));
  await ac('/ayarlar');
  await page.getByRole('tab', { name: 'Veri temizleme' }).click();
  await page.getByRole('tab', { name: /Kayıt seç/ }).click();
  const satir = page.locator('[data-kip="kart"] .tc-tablo tbody tr').filter({ hasNot: page.locator(':scope > .tc-tablo-eylem') }).filter({ has: page.locator('input') }).first();
  await expect(satir).toBeVisible();
  await page.keyboard.press('Shift');
  await satir.locator('input').first().focus();
  expect(await satir.evaluate((e) => e.matches(':has(:focus-visible)'))).toBe(true);
  expect(await satir.locator('td').first().evaluate((e) => getComputedStyle(e).transform)).toBe('none');
  expect(ag.hatalar).toEqual([]);
});
