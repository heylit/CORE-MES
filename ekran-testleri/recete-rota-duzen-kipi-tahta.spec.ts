import type { Locator } from '@playwright/test';
import { expect, test } from './ortak.ts';

// 4358: duzenle kipinde akis semasi ve akis tablosu gorunur kalir; palet kapaliyken yer tutmaz (3295 a), kapali panel ince serittir;
// tahta govdenin en genis parcasidir.
test.use({ hesap: 'ornek.yonetici' });

const genislik = async (l: Locator) => (await l.boundingBox())?.width ?? 0;

test('4358 duzenle kipinde tahta kapanmaz', async ({ page, ac }) => {
  const dar = (page.viewportSize()?.width ?? 0) < 1024;
  await ac('/recete-rota/schema');
  const sema = page.getByRole('region', { name: 'Ürün ve rotalar' });
  const R1 = sema.locator('[data-parca="R1"]');
  await expect(R1).toBeVisible({ timeout: 30_000 });
  await R1.getByRole('button', { name: 'Düzenle', exact: true }).first().click();
  const gorunum = sema.getByRole('group', { name: 'Görünüm' });
  for (const [ad, tahta] of [['Akış şeması', '.tc-rr1-canvas-kap'], ['Akış tablosu', '.tc-rr1-ftab']] as const) {
    await gorunum.getByRole('button', { name: ad }).click();
    const govde = sema.locator('.tc-rr1-body.tc-rr1-adimli');
    await expect(govde).toBeVisible();
    const t = await genislik(govde.locator(tahta).first());
    const g = await genislik(govde);
    if (dar) expect(t).toBeGreaterThanOrEqual(g - 2);
    else {
      expect(t).toBeGreaterThanOrEqual(g / 2);
      expect(await genislik(govde.locator('.tc-rr1-insp-serit').last())).toBeLessThan(t / 4);
    }
  }
});
