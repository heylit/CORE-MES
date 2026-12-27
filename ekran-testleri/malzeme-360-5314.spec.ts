import type { Page } from '@playwright/test';
import { expect, test } from './ortak.ts';

// 5314, 5369: malzemenin geleceği ve gideceği kartın Stok ve ihtiyaç sekmesindedir, stoktan ve eski Malzeme 360 adresinden oraya
// gidilir; "Gidecek" bölümünün eksiği MRP listesindekidir. Yalnız okuma adımları; miktarlar
// örnek veriyi değiştiren öteki dosyalardan etkilenmesin diye sunucunun cevabıyla karşılaştırılır.
const tasma = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const oku = async <T>(page: Page, yol: string): Promise<T> => (await page.request.get(`/api${yol}`)).json() as Promise<T>;
async function kartNo(page: Page): Promise<number> {
  const ad = 'ORNEK Yuvarlak çubuk Ø50';
  const l = await oku<{ satirlar: { malzemeId: number; ad: string }[] }>(page, `/stok/malzemeler?ara=${encodeURIComponent(ad)}`);
  const m = l.satirlar.find((x) => x.ad === ad);
  expect(m, `${ad} örnek veride`).toBeDefined();
  return m!.malzemeId;
}
async function stoktanAc(page: Page, ac: (yol: string) => Promise<unknown>): Promise<number> {
  const no = await kartNo(page);
  await ac(`/stok/malzemeler/${no}`);
  await page.getByRole('main').getByRole('link', { name: 'Malzeme kartı', exact: true }).click();
  await expect(page).toHaveURL(SEKME);
  return no;
}
const SEKME = /\/malzemeler\/kart\/ornek-cubuk\?sekme=stok$/;
const isler = (page: Page) => page.getByRole('table', { name: 'Malzemenin gideceği işler' });

test.describe('müdür', () => {
  test.use({ hesap: 'ornek.mudur' });
  test('stoktan kartın sekmesi açılır; eksik MRP listesindekiyle aynıdır, iş emrini açar; eski adres aynı yere gider', async ({ page, ag, ac }) => {
    const no = await stoktanAc(page, ac);
    await expect(isler(page)).toBeVisible();
    await expect(page.getByText(/^Bütün açık işlere .* verilecek/)).toBeVisible();
    const mrp = (await oku<{ satirlar: { malzeme: { id: number }; brut: number; net: number | null }[] }>(page, '/plan/mrp-ihtiyaci')).satirlar.find((x) => x.malzeme.id === no);
    const g = await oku<{ ihtiyac: { verilecek: string; eksik: string | null } | null }>(page, `/malzeme-izi/malzemeler/${no}/gidecek`);
    expect(mrp, 'örnek veride bu malzemeyi bekleyen iş var').toBeDefined();
    expect([Number(g.ihtiyac?.verilecek), Number(g.ihtiyac?.eksik)]).toEqual([mrp!.brut, mrp!.net]);
    await expect(page.getByText(mrp!.net! > 0 ? /^Eksik [\d.,]+ kg$/ : 'Eksik yok')).toBeVisible();
    expect(await tasma(page)).toBeLessThanOrEqual(0);
    await isler(page).getByRole('link', { name: /^MM-ORN-/ }).first().click();
    await expect(page).toHaveURL(/\/uretim-emirleri\/\d+/);
    await page.goBack();
    await expect(isler(page)).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`/stok/malzemeler/${no}$`));
    await ac(`/malzeme-izi/${no}`);
    await expect(page).toHaveURL(SEKME);
    await expect(isler(page)).toBeVisible();
    await ac('/malzeme-izi');
    await expect(page.getByRole('searchbox', { name: 'Katalogda ara' })).toBeVisible();
    expect(ag.hatalar).toEqual([]);
  });
});

test.describe('kalite', () => {
  test.use({ hesap: 'ornek.kalite' });
  test('yalnız ayrılan görünür: ihtiyaç, eksik ve tedarikçi ekranda da cevapta da yoktur', async ({ page, ag, ac }) => {
    const no = await stoktanAc(page, ac);
    await expect(page.getByText('Yalnız ayrılan miktar görünür. İhtiyaç ve eksik, Planlama yetkisiyle görünür.')).toBeVisible();
    await expect(page.getByText('Verilecek', { exact: true })).toHaveCount(0);
    await expect(page.getByText(/^Eksik/)).toHaveCount(0);
    expect(await oku<object>(page, `/malzeme-izi/malzemeler/${no}/gidecek`)).toMatchObject({ ihtiyacDurumu: 'yetki-yok', ihtiyac: null, hesapsizIs: null });
    expect(await oku<object>(page, `/malzeme-izi/malzemeler/${no}`)).toMatchObject({ tedarikciGorunur: false });
    expect(await tasma(page)).toBeLessThanOrEqual(0);
    expect(ag.hatalar).toEqual([]);
  });
});
