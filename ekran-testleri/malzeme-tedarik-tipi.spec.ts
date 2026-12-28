import type { Page } from '@playwright/test';
import { expect, malzemeKartiAc, tasmaOlc, test } from './ortak.ts';

// 5459: Tedarik tipi çoklu seçimdir ve dört türde de vardır. Kayda basılmaz (örnek veri değişmez); değerin saklanması birim testlerinde ölçülür.
test.use({ hesap: 'ornek.yonetici' });

async function ticariAc(page: Page) {
  const b = page.getByRole('group', { name: 'Kart bölümleri' }).getByRole('button', { name: /Ticari/ });
  if ((await b.getAttribute('aria-expanded')) !== 'true') await b.click();
  const kutu = page.getByRole('group', { name: 'Tedarik tipi' });
  await kutu.scrollIntoViewIfNeeded();
  return kutu;
}
const secili = (kutu: Awaited<ReturnType<typeof ticariAc>>) => kutu.locator('button[aria-pressed="true"]');

test('hammadde ve mamulde birden çok tedarik tipi seçilir, yatay taşma yok', async ({ page, ac, ag }, bilgi) => {
  await ac('/malzemeler');
  await page.getByRole('searchbox', { name: 'Katalogda ara' }).fill('ORNEK Yuvarlak');
  await malzemeKartiAc(page, 'ORNEK Yuvarlak çubuk Ø50');
  await expect(page).toHaveURL(/\/malzemeler\/kart\//);
  await ac(`/malzemeler/yeni?kart=${page.url().split('/kart/')[1]!.split('?')[0]!}`);
  const hammadde = await ticariAc(page);
  await expect(hammadde.getByRole('button')).toHaveText(['Satın alma', 'Müşteri malzemesi']);
  for (const ad of ['Satın alma', 'Müşteri malzemesi']) await hammadde.getByRole('button', { name: ad, exact: true }).click();
  await expect(secili(hammadde)).toHaveText(['Satın alma', 'Müşteri malzemesi']);
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  await page.screenshot({ path: bilgi.outputPath('hammadde.png') });

  await ac('/malzemeler/yeni?tur=mamul');
  await page.getByRole('textbox', { name: 'Ürün adı *' }).fill('ORN pompa');
  const mamul = await ticariAc(page);
  for (const ad of ['Üretim', 'Müşteri malzemesi']) await mamul.getByRole('button', { name: ad, exact: true }).click();
  await expect(secili(mamul)).toHaveText(['Üretim', 'Müşteri malzemesi']);
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  await page.screenshot({ path: bilgi.outputPath('mamul.png') });
  expect(ag.hatalar).toEqual([]);
  expect(ag.yazmalar).toEqual([]);
});
