import type { Page } from '@playwright/test';
import { expect, test } from './ortak.ts';

// 4174 dilim 2, 4291 (karar a): Projeler, tek "Logo'da ara" penceresinde alma. Logo okuması sahte cevapla denenir; ekran gerçek bileşendir. Kurallar: proje onaylı CORE
// siparişiyle açılır (taslak seçilemez), aynı kodlu CORE projesi yalnız bağlanır, eksiklide işlem yok; liste kaymaz, dokunma boyu korunur.
test.use({ hesap: 'ornek.yonetici' });

// 4291: arama ve alma listedeki tek "Logo'da ara" penceresinde.
const penceredeAra = async (page: Page, ac: (yol: string) => Promise<void>, yol: string, metin: string): Promise<void> => {
  await page.route('**/api/logo/belge-arama-durumu', (r) => r.fulfill({ json: { acik: true, neden: null } }));
  await ac(yol);
  await page.getByRole('button', { name: 'Logo\'da ara' }).click();
  const p = page.getByRole('dialog');
  await p.getByLabel('Aranan').fill(metin);
  await p.getByRole('button', { name: 'Ara', exact: true }).click();
};
const araDugmesi = (page: Page) => page.getByRole('dialog').getByRole('button', { name: 'Ara', exact: true });

const K = (o: Record<string, unknown>) => ({
  logoKayitNo: 1, kod: 'ORN.PRJ31', ad: 'ORN Kalıp pimi hattı ve montaj fikstürleri 2027', cariKodu: 'ORN-ALICI-1234', durum: 'alinabilir', core: null, bagla: null, siparisler: [], eksikler: [], ...o,
});
const CEVAP = {
  durum: 'tamam', ileti: null,
  kayitlar: [
    K({ siparisler: [
      { siparisId: 132, no: 'SS-2026-132', firmaAd: 'ORN Makine ve Kalıp Sanayi Ticaret A.Ş.', onayli: true },
      { siparisId: 135, no: 'SS-2026-135', firmaAd: 'ORN Makine', onayli: false },
      { siparisId: 137, no: 'SS-2026-137', firmaAd: 'ORN Makine', onayli: true },
    ] }),
    K({ logoKayitNo: 3, kod: 'ORN.PRJ24', ad: 'ORN Mil grubu', durum: 'bagla', bagla: { projeId: 41, kod: 'ORN.PRJ24', ad: 'ORN Mil grubu' } }),
    K({ logoKayitNo: 4, kod: 'ORN-PRJ-27', ad: 'ORN Flanş seti', durum: 'eksikli', eksikler: ['Bu projenin CORE\'a alınmış siparişi yok.'] }),
  ],
};
const sayfaTasmaz = async (page: Page): Promise<void> => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'sayfa yatay taşmaz').toBeLessThanOrEqual(0);
};
const listeKaymaz = async (page: Page): Promise<void> => {
  const kap = page.locator('.tc-pla-kayitlar .tc-tablo-kap');
  expect(await kap.evaluate((e) => e.scrollWidth - e.clientWidth), 'liste yatay kaymaz').toBeLessThanOrEqual(0);
};
const dokunmaBoyu = async (page: Page, ...hedefler: ReturnType<Page['locator']>[]): Promise<void> => {
  if ((page.viewportSize()?.width ?? 1280) >= 1280) return;
  for (const h of hedefler) expect((await h.boundingBox())?.height ?? 0, 'dokunma boyu').toBeGreaterThanOrEqual(44);
};
const ayrintiTasmaz = async (page: Page): Promise<void> => {
  const kart = page.locator('.tc-pla-ayrinti');
  expect(await kart.evaluate((e) => e.scrollWidth - e.clientWidth), 'ayrıntı taşmaz').toBeLessThanOrEqual(0);
  for (const r of await page.locator('.tc-pla-secenek .tc-pla-no').all()) {
    const k = await r.boundingBox();
    expect(k?.height ?? 0, 'sipariş no tek satırda').toBeLessThan(32);
  }
};

test('Logo\'dan proje al: onaylı siparişle açılır, taslak seçilemez; aynı kodlu yalnız bağlanır; eksiklide işlem yok; liste ve ayrıntı taşmaz', async ({ page, ac }) => {
  const istekler: { yol: string; govde: unknown }[] = [];
  await page.route('**/api/logo/proje-alma?*', (r) => r.fulfill({ json: CEVAP }));
  await page.route('**/api/logo/proje-alma/al', (r) => { istekler.push({ yol: 'al', govde: r.request().postDataJSON() }); return r.fulfill({ json: { projeId: 57, kod: 'ORN.PRJ31' } }); });
  await page.route('**/api/logo/proje-alma/bagla', (r) => { istekler.push({ yol: 'bagla', govde: r.request().postDataJSON() }); return r.fulfill({ json: { projeId: 41, kod: 'ORN.PRJ24' } }); });
  await penceredeAra(page, ac, '/projeler', 'ORN.PRJ');

  const sekmeler = page.getByRole('tablist', { name: 'Logo projeleri' });
  await expect(page.getByRole('radio', { name: /SS-2026-135/ })).toBeDisabled();
  await expect(page.getByRole('radio', { name: /SS-2026-132/ })).toBeEnabled();
  await sayfaTasmaz(page);
  await listeKaymaz(page);
  await ayrintiTasmaz(page);
  await dokunmaBoyu(page, araDugmesi(page), page.getByRole('button', { name: 'Projeyi aç ve bağla' }));

  await page.getByRole('radio', { name: /SS-2026-137/ }).check();
  await page.getByRole('button', { name: 'Projeyi aç ve bağla' }).click();
  await expect(page.getByText('CORE\'da açık ve Logo kaydına bağlı', { exact: false })).toBeVisible();
  await dokunmaBoyu(page, page.locator('.tc-pla-ayrinti a').first());

  await sekmeler.getByRole('tab', { name: /Bağlanacak/ }).click();
  await expect(page.getByRole('button', { name: 'Projeyi aç ve bağla' })).toHaveCount(0);
  // 4291: satırın yanında da Bağla var; ayrıntıdaki onaylı yol denenir.
  await expect(page.locator('.tc-pla-kayitlar').getByRole('button', { name: 'Bağla' })).toBeVisible();
  await page.locator('.tc-pla-ayrinti').getByRole('button', { name: 'Bağla' }).click();
  await expect(page.getByText('CORE\'da açık ve Logo kaydına bağlı', { exact: false })).toBeVisible();

  await sekmeler.getByRole('tab', { name: /Eksikli/ }).click();
  await expect(page.getByText('Bu projenin CORE\'a alınmış siparişi yok.')).toBeVisible();
  await expect(page.getByRole('button', { name: /Projeyi aç ve bağla|^Bağla$/ })).toHaveCount(0);
  await sayfaTasmaz(page);

  expect(istekler).toEqual([
    { yol: 'al', govde: { logoKayitNo: 1, kod: 'ORN.PRJ31', siparisId: 137 } },
    { yol: 'bagla', govde: { logoKayitNo: 3, kod: 'ORN.PRJ24' } },
  ]);
});
