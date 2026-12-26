import { expect, tasmaOlc, test } from './ortak.ts';

// 5239: telefonda ana sayfada önce yapılacak işler, altında halkalar; tablet ve bilgisayarda halkalar üsttedir.
test.use({ hesap: 'ornek.mudur' });

test('ana sayfada telefonda işler halkaların üstünde ve ilk ekrandadır, geniş ekranda halkalar üsttedir', async ({ page, ac, ag }, bilgi) => {
  await ac('/');
  const isler = page.getByRole('region', { name: 'Bugün dikkat' }), halkalar = page.getByRole('region', { name: 'Göstergeler' });
  await expect(halkalar.getByRole('button').first()).toBeVisible({ timeout: 20_000 });
  await expect(isler.getByText('Yükleniyor…')).toHaveCount(0);
  const [i, h] = await Promise.all([isler.boundingBox(), halkalar.boundingBox()]);
  if (bilgi.project.name === 'g360') {
    expect(i!.y + i!.height).toBeLessThanOrEqual(h!.y);
    await expect(isler.getByRole('heading', { name: /Bugün dikkat/ })).toBeInViewport({ ratio: 1 });
  } else {
    expect(h!.y + h!.height).toBeLessThanOrEqual(i!.y);
  }
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `/tmp/tmiv2-ekran/5239-${bilgi.project.name}.png` });
  await page.screenshot({ path: `/tmp/tmiv2-ekran/5239-tam-${bilgi.project.name}.png`, fullPage: true });
  expect(ag.hatalar).toEqual([]);
});
