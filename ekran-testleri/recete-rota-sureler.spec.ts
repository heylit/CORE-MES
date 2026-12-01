import { expect, tasmaOlc, test } from './ortak.ts';

// 4097: Süreler ortak veri ızgarasıdır; asıl iş gerçekleşen işlem girdisidir: 1280x800'de kaydırmadan tablo kabının içinde görünür,
// Ürün sütunu yana kayarken yerinde kalır, sayfa yana taşmaz.
test.use({ hesap: 'ornek.yonetici' });

const kap = '.tc-rr2 .tc-tablo-kap';

test('gerçekleşen işlem girdisi 1280de kaydırmadan kapta; Ürün yapışık; sayfa taşmaz', async ({ page, ag, ac }, bilgi) => {
  await ac('/recete-rota/sureler');
  const k = page.locator(kap);
  await expect(k.locator('tbody tr[data-satir]').first()).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  if (bilgi.project.name === 'g360') return;
  const girdi = k.getByRole('textbox', { name: /^Gerçekleşen işlem dakika/ }).first();
  const kutu = (await k.boundingBox())!;
  if (bilgi.project.name === 'g1280') {
    expect(await k.evaluate((el) => el.scrollLeft)).toBe(0);
    const g = (await girdi.boundingBox())!;
    expect(g.x + g.width, 'girdi kabın sağ kenarı içinde').toBeLessThanOrEqual(kutu.x + kutu.width);
  }
  const urun = k.locator('thead tr:first-child th[data-sutun="urun"]');
  const once = (await urun.boundingBox())!.x;
  await girdi.scrollIntoViewIfNeeded();
  expect(Math.abs((await urun.boundingBox())!.x - once), 'Ürün başlığı yerinde').toBeLessThanOrEqual(1);
  await expect(girdi).toBeInViewport();
  expect(ag.hatalar).toEqual([]);
});
