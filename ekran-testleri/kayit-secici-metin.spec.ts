import { expect, test } from './ortak.ts';

// 4004: ortak kayıt seçicide seçili kayıt tam metinle okunur: ipucu ve erişilebilir ad tam metindir; metin her genişlikte
// "…" ile kesilmez, satıra sarar. Arama cevabı sahte ve uydurmadır (uzun ad örnek veride yok). Ad, en geniş pencerede de
// (büyük pencere en çok 1200 px, 4149) tek satıra sığmayacak uzunluktadır.
const UZUN = {
  id: 9001, kod: 'ORN-F-01', aktif: true, ust: null,
  ad: 'ORN Uzun Adlı Deneme Makine ve Kalıp Sanayi Ticaret Anonim Şirketi Organize Sanayi Bölgesi Üretim Tesisleri ve Yedek Parça Dağıtım Merkezi Şubesi',
};

test.use({ hesap: 'ornek.planlama' });

test('toplantı formunda seçili uzun firma adı tam okunur ve satıra sarar', async ({ page, ag, ac }, bilgi) => {
  await page.route('**/api/toplantilar/konu-ara?*', (r) => r.fulfill({ json: { sonuclar: [UZUN], dahaVar: false } }));
  await ac('/toplantilar');
  await page.getByRole('button', { name: 'Toplantı ekle' }).click();
  const pencere = page.getByRole('dialog', { name: 'Yeni toplantı' });
  await pencere.getByLabel('Konu', { exact: true }).selectOption('firma');
  await pencere.getByRole('button', { name: 'Firma' }).click();
  await page.getByRole('option', { name: /ORN-F-01/ }).click();
  const tam = `${UZUN.kod} ${UZUN.ad}`;
  const dugme = pencere.getByRole('button', { name: `Firma: ${tam}` });
  await expect(dugme).toHaveAttribute('title', tam);
  const metin = dugme.locator('.tc-ksecici-metin');
  await expect(metin).toHaveText(tam);
  const olcu = await metin.evaluate((e) => ({ sw: e.scrollWidth, cw: e.clientWidth, boy: e.getBoundingClientRect().height, satir: parseFloat(getComputedStyle(e).lineHeight) }));
  // Uzun ad her genişlikte satıra sarar.
  expect(olcu.sw, 'metin kesiliyor').toBeLessThanOrEqual(olcu.cw);
  expect(olcu.boy, 'metin satıra sarmadı').toBeGreaterThan(olcu.satir * 1.5);
  await pencere.screenshot({ path: bilgi.outputPath('kayit-secici-uzun.png') });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});
