import type { Page } from '@playwright/test';
import { expect, test } from './ortak.ts';

// 4470 D7 (T15): Stok Merkezi üç sayfa uçtan uca, ORN örnek veriyle ve yalnız okuma adımlarıyla. Satır eylemi var olan
// pencereyi açar; malzeme ve konum içi sekmeler adrese yazılır; hiçbir ölçüde sayfa yana taşmaz; telefonda eylem satırdadır.
test.use({ hesap: 'ornek.depo' });

const tasma = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
// Sayfa yalnız okunur: oturum dışında hiçbir yazma isteği gitmez.
function yazmalariSay(page: Page): string[] {
  const yazmalar: string[] = [];
  page.on('request', (r) => { if (r.method() !== 'GET' && r.url().includes('/api/') && !r.url().includes('/api/oturum')) yazmalar.push(`${r.method()} ${r.url()}`); });
  return yazmalar;
}

test('İşler: satır eylemi var olan pencereyi açar, kapatınca yazma gitmez; eylem satırda, sayfa taşmaz', async ({ page, ag, ac }) => {
  const yazmalar = yazmalariSay(page);
  await ac('/stok');
  const tablo = page.getByRole('table', { name: 'Bekleyen depo işleri' });
  await expect(tablo).toBeVisible();
  const dugme = tablo.getByRole('button', { name: 'Teslim et' }).first();
  await expect(dugme).toBeVisible();
  expect(await dugme.evaluate((e) => e.closest('tr') !== null), 'eylem düğmesi kendi satırında').toBe(true);
  await dugme.scrollIntoViewIfNeeded();
  const k = await dugme.boundingBox();
  expect(k !== null && k.x >= 0 && k.x + k.width <= (page.viewportSize()?.width ?? 0), 'eylem düğmesi ekranın içinde').toBe(true);
  expect(await tasma(page)).toBeLessThanOrEqual(0);
  await dugme.click();
  await expect(page.getByRole('dialog').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(yazmalar).toEqual([]);
  expect(ag.hatalar).toEqual([]);
});

test('Malzemeler: tür cipi aynı sayfada, malzeme içi sekme geçişi adrese yazılır; sayfa taşmaz', async ({ page, ag, ac }) => {
  const yazmalar = yazmalariSay(page);
  await ac('/stok/malzemeler');
  await page.getByRole('group', { name: 'Malzeme türü' }).getByRole('button', { name: 'Kimyasal' }).click();
  await expect(page).toHaveURL(/\/stok\/malzemeler\?tur=kimyasal/);
  expect(await tasma(page)).toBeLessThanOrEqual(0);
  await page.getByRole('group', { name: 'Malzeme türü' }).getByRole('button', { name: 'Bütün türler' }).click();
  await page.getByText(/^ORNEK Yuvarlak/).first().click();
  await expect(page).toHaveURL(/\/stok\/malzemeler\/\d+/);
  await page.getByRole('tab', { name: /^Hareketler/ }).click();
  await expect(page).toHaveURL(/bolum=hareketler/);
  await expect(page.getByRole('table', { name: 'Hareketler' })).toBeVisible();
  await page.getByRole('tab', { name: /^Belgeler/ }).click();
  await expect(page).toHaveURL(/bolum=belgeler/);
  await expect(page.getByText('Fişler ve belgeler').first()).toBeVisible();
  expect(await tasma(page)).toBeLessThanOrEqual(0);
  expect(yazmalar).toEqual([]);
  expect(ag.hatalar).toEqual([]);
});

test('Depo ve konumlar: sekmeler kesilmez; konum içi Depo ve konumlar altında, sekmeler adrese yazılır', async ({ page, ag, ac }) => {
  const yazmalar = yazmalariSay(page);
  await ac('/stok/depo');
  const serit = page.getByRole('tablist', { name: 'Depo ve konumlar bölümleri' });
  await expect(serit.getByRole('tab', { name: /Konumlar/ })).toBeVisible();
  const genislik = page.viewportSize()?.width ?? 0;
  for (const s of await serit.getByRole('tab').all()) {
    await s.scrollIntoViewIfNeeded();
    const k = await s.boundingBox();
    expect(k !== null && k.x >= 0 && k.x + k.width <= genislik, `${await s.innerText()} sekmesi kesik`).toBe(true);
  }
  expect(await tasma(page)).toBeLessThanOrEqual(0);
  const konumlar = await (await page.request.get('/api/stok/konumlar?sayfaBoyu=200')).json() as { satirlar: { id: number; kod: string }[] };
  const zemin = konumlar.satirlar.find((x) => x.kod === 'ORN-ZEMIN-1');
  expect(zemin, 'ORN-ZEMIN-1 örnek veride').toBeDefined();
  await ac(`/stok/konumlar/${zemin!.id}`);
  await expect(page).toHaveURL(new RegExp(`/stok/depo/konumlar/${zemin!.id}$`));
  await expect(page.getByRole('heading', { name: 'ORN-ZEMIN-1' })).toBeVisible();
  await page.getByRole('tab', { name: /^Hareketler/ }).click();
  await expect(page).toHaveURL(/bolum=hareketler/);
  expect(await tasma(page)).toBeLessThanOrEqual(0);
  expect(yazmalar).toEqual([]);
  expect(ag.hatalar).toEqual([]);
});
