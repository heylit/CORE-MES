import { expect, test } from './ortak.ts';

// Kart kipinde (dar ekran) yalnız eylem sütunu olan satır odakta sola kayar ve eylemi açar; eylemsiz satırda kayma,
// girdiye yazarken satırı yerinden oynatır ve kart kenarını keser.
test.use({ hesap: 'ornek.yonetici' });

test('kart kipinde eylemsiz satır odakta kaymaz', async ({ page, ag, ac }) => {
  test.skip((page.viewportSize()?.width ?? 0) >= 768, 'kart kipi dar ekrandadır');
  await ac('/stok/malzemeler');
  const satir = page.locator('[data-kip="kart"] .tc-tablo tbody tr').filter({ hasNot: page.locator(':scope > .tc-tablo-eylem') }).filter({ has: page.locator('input') }).first();
  await expect(satir).toBeVisible();
  await page.keyboard.press('Shift');
  await satir.locator('input').first().focus();
  expect(await satir.evaluate((e) => e.matches(':has(:focus-visible)'))).toBe(true);
  expect(await satir.locator('td').first().evaluate((e) => getComputedStyle(e).transform)).toBe('none');
  expect(ag.hatalar).toEqual([]);
});
