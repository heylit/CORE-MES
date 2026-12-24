import { readFile } from 'node:fs/promises';
import { expect, test } from './ortak.ts';

// 4927 (ST-10): ham malzeme sayım formu düzenindeki liste, örnek veriyle; yalnız okur.
test.use({ hesap: 'ornek.depo' });

test('Son düzeltmeler sekmesinden sayım listesi iner; Göz say sekmesinde düğme yoktur', async ({ page, ag, ac }) => {
  await ac('/stok/sayim-duzeltme');
  await expect(page.getByRole('tab', { name: 'Göz say' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Sayım listesi/ })).toHaveCount(0);
  await page.getByRole('tab', { name: 'Son düzeltmeler' }).click();
  const dugme = page.getByRole('button', { name: 'Sayım listesi (form düzeni)' });
  await expect(dugme).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  const [dosya] = await Promise.all([page.waitForEvent('download'), dugme.click()]);
  expect(dosya.suggestedFilename()).toMatch(/^ham-malzeme-sayim-listesi-\d{4}-\d{2}-\d{2}\.csv$/);
  const satirlar = (await readFile(await dosya.path(), 'utf8')).split('\r\n');
  expect(satirlar[0]).toContain('"Parça adı";"Raf";"Adet";"Malzeme cinsi";"Stok ölçüleri";"İş emri no (malzemeye ayrılan)";"GMR no";"Proje";"Müşteri"');
  expect(satirlar.length).toBeGreaterThan(1);
  expect(ag.hatalar).toEqual([]);
});
