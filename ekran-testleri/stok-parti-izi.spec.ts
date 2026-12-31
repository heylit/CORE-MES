import type { Page } from '@playwright/test';
import { expect, test } from './ortak.ts';

// 4927 (ST-2, MZ-2, MZ-5): üretilen partiden malzemesine, oradan geri; örnek veriyle (biten emrin partisi ve ona düşülen çubuk lotu),
// yalnız okuma adımlarıyla.
const tasma = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
async function kartNo(page: Page, ad: string): Promise<number> {
  const l = await (await page.request.get(`/api/stok/malzemeler?ara=${encodeURIComponent(ad)}`)).json() as { satirlar: { malzemeId: number; ad: string }[] };
  const m = l.satirlar.find((x) => x.ad === ad);
  expect(m, `${ad} örnek veride`).toBeDefined();
  return m!.malzemeId;
}

test.describe('depocu', () => {
  test.use({ hesap: 'ornek.depo' });
  test('üretilen partinin izinde malzemesi, lotun izinde üretilen parti görünür; emir numarası düz yazıdır', async ({ page, ag, ac }) => {
    await ac(`/stok/malzemeler/${await kartNo(page, 'ORNEK Mil')}?bolum=partiler`);
    const partiler = page.getByRole('table', { name: 'Üretilen partiler' });
    await expect(partiler).toBeVisible();
    const urunLotu = (await partiler.getByText(/^LT-\d+$/).first().innerText()).trim();
    expect(await tasma(page)).toBeLessThanOrEqual(0);
    await partiler.getByRole('button', { name: 'İz', exact: true }).first().click();
    const urun = page.getByRole('dialog', { name: `${urunLotu} izi` });
    const malzeme = urun.getByRole('table', { name: 'Yapıldığı malzeme' });
    await expect(malzeme.getByText('ORNEK Yuvarlak çubuk Ø50')).toBeVisible();
    await expect(urun.getByText(/^MM-ORN-00001-/).first()).toBeVisible();
    await expect(urun.getByRole('link', { name: /^MM-ORN-/ })).toHaveCount(0);
    const lotDugmesi = malzeme.getByRole('button', { name: /^LT-/ }).first();
    const lot = (await lotDugmesi.innerText()).trim();
    await lotDugmesi.click();
    const hammadde = page.getByRole('dialog', { name: `${lot} izi` });
    await expect(hammadde.getByRole('table', { name: 'Üretilen partiler' }).getByText(urunLotu)).toBeVisible();
    expect(await tasma(page)).toBeLessThanOrEqual(0);
    await hammadde.getByRole('button', { name: `${urunLotu} izine dön` }).click();
    await expect(urun).toBeVisible();
    expect(ag.hatalar).toEqual([]);
  });
});

test.describe('yönetici', () => {
  test.use({ hesap: 'ornek.yonetici' });
  test('malzeme kartındaki lot kendi izini açar, geri tuşu karta döner', async ({ page, ag, ac }) => {
    const no = await kartNo(page, 'ORNEK Yuvarlak çubuk Ø50');
    await ac(`/malzeme-izi/${no}`);
    const lot = page.getByRole('link', { name: /^LT-/ }).first();
    // Bağın yazısında lotun yanında tedarikçi lotu ve döküm de durur; pencerenin adı yalnız lottur.
    const lotNo = /^LT-\d+/.exec((await lot.innerText()).trim())?.[0] ?? '';
    expect(lotNo).not.toBe('');
    await lot.click();
    await expect(page.getByRole('dialog', { name: `${lotNo} izi` })).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/\/malzemeler\/kart\/ornek-cubuk/);
    await expect(page.getByText('ORNEK Yuvarlak çubuk Ø50').first()).toBeVisible();
    expect(ag.hatalar).toEqual([]);
  });
});
