import type { Locator } from '@playwright/test';
import { expect, test } from './ortak.ts';

// 4358: duzenlerken hat ve tablo gorunur kalir, alanin tamamini kullanir; yaninda palet ya da panel seridi yer tutmaz (5358).
test.use({ hesap: 'ornek.yonetici' });

const genislik = async (l: Locator) => (await l.boundingBox())?.width ?? 0;

test('4358 duzenlerken hat ve tablo alanin tamamini kullanir', async ({ page, ac }) => {
  await ac('/recete-rota/schema');
  const sema = page.getByRole('region', { name: 'Ürün ve rotalar' });
  const R1 = sema.locator('[data-parca="R1"]');
  await expect(R1).toBeVisible({ timeout: 30_000 });
  const gorunum = sema.getByRole('group', { name: 'Görünüm' });
  for (const [ad, tahta] of [['Yatay hat', '.tc-rr1-hat'], ['Tablo', '.tc-rr1-rt']] as const) {
    await gorunum.getByRole('button', { name: ad }).click();
    await expect(sema.locator(tahta)).toBeVisible();
    expect(await genislik(sema.locator(tahta)), ad).toBeGreaterThanOrEqual(await genislik(R1) * 0.95);
  }
});
