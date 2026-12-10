import { ORNEK_ESLEME, ORNEK_SAYIM } from '../istemci/src/moduller/tezgah-baglantisi/fikstur-deneme.ts';
import { expect, tasmaOlc, test } from './ortak.ts';

// Sayılacak sayaç (kart 4347 D3): Makine eşlemede seçim ve "birden çok sayaç" uyarısı, Sayım'da bölüm başı uyarı her genişlikte görünür
// ve taşmaz. Uçlar sahte cevapla (ORN- fikstür).
test.use({ hesap: 'ornek.yonetici' });

test('Makine eşleme: sayaç seçimi ve birden çok sayaç uyarısı görünür, taşmaz', async ({ page, ag, ac }) => {
  await page.route('**/api/tezgah-baglantisi/deneme/esleme', (r) => r.fulfill({ json: ORNEK_ESLEME() }));
  await ac('/tezgah-baglantisi/esleme');
  const secim = page.getByLabel('ORN-T09 sayılacak sayaç');
  await secim.scrollIntoViewIfNeeded();
  await expect(secim).toBeVisible();
  await expect(page.getByText('Birden çok sayaç var, seçin')).toBeVisible();
  await expect(page.getByText('PLC sayacı (Heidenhain ayarı)')).toBeVisible();
  // Seçim kutusu seçili metni kırpmaz.
  const kirpma = await secim.evaluate((e) => e.scrollWidth - e.clientWidth);
  expect(kirpma, 'seçim kutusu metni kırpmaz').toBeLessThanOrEqual(0);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await page.screenshot({ path: test.info().outputPath('esleme-sayac.png'), fullPage: true });
  expect(ag.hatalar).toEqual([]);
});

test('Sayım: çok sayaçlı tezgâhta bölüm başı uyarı görünür, sarar, taşmaz', async ({ page, ag, ac }) => {
  const v = ORNEK_SAYIM();
  v.makineler[0]!.cokluSayac = true;
  await page.route('**/api/tezgah-baglantisi/deneme/sayim**', (r) => r.fulfill({ json: v }));
  await ac('/tezgah-baglantisi/sayim');
  const not = page.getByText(/birden çok parça sayacı gönderiyor/);
  await not.scrollIntoViewIfNeeded();
  await expect(not).toBeVisible();
  const tasma = await not.evaluate((e) => (e.parentElement as HTMLElement).scrollWidth - (e.parentElement as HTMLElement).clientWidth);
  expect(tasma, 'uyarı satırı taşmaz').toBeLessThanOrEqual(0);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await page.screenshot({ path: test.info().outputPath('sayim-coklu-sayac.png'), fullPage: true });
  expect(ag.hatalar).toEqual([]);
});
