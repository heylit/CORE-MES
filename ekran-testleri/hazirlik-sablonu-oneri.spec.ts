import { expect, test } from './ortak.ts';

// 3948: Adım Durumu › Şablon'da türün önerilen hazırlık listesi. "Önerileni yükle" yalnız işaretleri doldurur (yazma yok); 360, 768 ve 1280'de
// öneri bölümü sayfayı taşırmaz, düğmeler parmak boyundadır. Yönetici müdürdür: durduran madde (CNC) öneriyle kapanır ve uyarısı görünür.
test('önerilen liste yüklenir; kalite türünde CNC ve aparat gerekmez olur, ölçü aleti gerekli kalır', async ({ page, ac }) => {
  await ac('/adim-durumu?gorunum=sablon');
  const secim = page.getByLabel('Operasyon türü');
  await expect(secim).toBeEnabled();
  const deger = await secim.evaluate((s: HTMLSelectElement) => [...s.options].find((o) => o.text.startsWith('Giriş kalite kontrol'))?.value ?? '');
  expect(deger).not.toBe('');
  await secim.selectOption(deger);
  const grup = page.getByRole('group', { name: 'Önerilen liste' });
  await expect(grup).toContainText('Kalite');
  const yukle = grup.getByRole('button', { name: 'Önerileni yükle' });
  await yukle.click();
  await expect(page.getByRole('checkbox', { name: /CNC kurulumu/ })).not.toBeChecked();
  await expect(page.getByRole('checkbox', { name: /^Aparat/ })).not.toBeChecked();
  await expect(page.getByRole('checkbox', { name: /Ölçü aleti/ })).toBeChecked();
  await expect(page.getByText('Bu türdeki adımlar bu madde olmadan başlatılabilir.')).toBeVisible();
  await expect(page.getByLabel(/Gerekçe/)).toHaveValue('Önerilen liste (Kalite)');
  for (const d of await grup.getByRole('button').all()) expect((await d.boundingBox())?.height ?? 0, 'düğme parmak boyunda').toBeGreaterThanOrEqual(44);
  const kutu = await grup.boundingBox();
  const en = page.viewportSize()?.width ?? 0;
  expect((kutu?.x ?? 0) + (kutu?.width ?? 0), 'öneri bölümü ekrana sığar').toBeLessThanOrEqual(en);
  const tasan = await grup.evaluate((g) => { const k = g.getBoundingClientRect(); return [...g.children].filter((c) => c.getBoundingClientRect().right > k.right + 1).map((c) => c.textContent); });
  expect(tasan, 'öneri bölümündeki düğme kutudan taşmaz').toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'sayfa yatay taşmaz').toBeLessThanOrEqual(0);
});
