import type { Locator, Page } from '@playwright/test';
import { expect, test, yazi130 } from './ortak.ts';

// 4283: yeni üretim emri büyük pencerede açılır; "Emri oluştur" alt çubukta her ölçüde görünür (uzun formda da), hata orada çıkar;
// geniş alanlar 768 ve üstünde iki sütun (1280'de üç sütunun ikisi), dar ekranda pencere yatay taşmaz. Proje seçenekleri uydurma ORN- cevaptır (tohumda proje yok).
test.use({ hesap: 'ornek.yonetici' });

const SECENEK = {
  projeZorunlu: true, revizyon: null, rotasizAcik: true,
  projeler: [
    { id: 901, kod: 'ORN-PRJ-01', ad: 'ORN proje bir', satirlar: [
      { id: 9101, siparisNo: 'ORN-SIP-1', satirNo: 1, adet: '250', termin: '2030-12-28', acikEmirAdedi: '0', partiler: [] },
      { id: 9102, siparisNo: 'ORN-SIP-1', satirNo: 2, adet: '120', termin: '2031-01-15', acikEmirAdedi: '0', partiler: [] },
    ] },
    { id: 902, kod: 'ORN-PRJ-02', ad: 'ORN proje iki', satirlar: [{ id: 9103, siparisNo: 'ORN-SIP-2', satirNo: 1, adet: '80', termin: '2031-01-08', acikEmirAdedi: '0', partiler: [] }] },
  ],
};

// 4924: pencere ürünsüz ve adetsiz açılır; listenin başındaki rotalı ürün seçilir.
async function urunSec(page: Page, form: Locator) {
  await form.getByRole('button', { name: 'Ürün', exact: true }).click();
  await page.getByRole('listbox', { name: 'Ürün' }).getByRole('option').first().click();
}

async function formAc(page: Page, ac: (yol: string) => Promise<void>) {
  await page.route('**/api/adimli-emirler/acilis-secenekleri**', (r) => r.fulfill({ json: SECENEK }));
  // Emir köprüsü plan yerleşimini de okur; plan motorunun tohum verideki sonucu bu formun konusu değil, boş yerleşim verilir.
  await page.route('**/api/plan/motor-yerlesimi', (r) => r.fulfill({ json: {
    hesaplanma: '2030-01-01T08:00:00.000Z', ayar: { kural: 'oncelik', yon: 'ileri', tamponGun: 0 }, yerlesimler: [], yerlesmeyen: [], ekranYerlesimi: {}, uyarilar: [],
  } }));
  await ac('/uretim-emirleri?yeni=1');
  const form = page.getByRole('dialog', { name: 'Yeni üretim emri' });
  await expect(form.getByRole('button', { name: 'Ürün', exact: true })).toHaveText('Ürün seçin');
  await expect(form.getByRole('textbox', { name: 'Miktar', exact: true })).toHaveValue('');
  return form;
}

for (const buyuk of [false, true]) {
  test(`yeni emir formu: alt çubuk, hata ve genişlik${buyuk ? ' (%130 yazı)' : ''}`, async ({ page, ag, ac }) => {
    const genislik = page.viewportSize()!.width;
    test.skip(buyuk && genislik !== 360, '%130 yazı yalnız 360 px');
    if (buyuk) await yazi130(page);
    const form = await formAc(page, ac);
    const olustur = form.getByRole('button', { name: 'Emri oluştur' });
    await expect(olustur).toBeInViewport({ ratio: 1 });
    if (genislik >= 1280) expect((await form.boundingBox())!.width).toBeGreaterThan(1000);

    await olustur.click();
    const hata = form.locator('[data-alt]').getByRole('alert');
    await expect(hata).toHaveText('Ürün seçin.');
    await urunSec(page, form);
    await expect(form.getByRole('button', { name: 'Proje', exact: true })).toBeVisible();
    await olustur.click();
    await expect(hata).toHaveText('Proje seçin.');
    await expect(hata).toBeInViewport({ ratio: 1 });
    expect(ag.yazmalar).toEqual([]);

    // Geniş alan (Ürün) 768 ve üstünde iki sütun kaplar; dar ekranda tek sütun, pencere gövdesi yatay taşmaz.
    const urun = (await form.getByRole('button', { name: 'Ürün', exact: true }).boundingBox())!.width;
    const tur = (await form.getByRole('combobox', { name: 'Emir türü' }).boundingBox())!.width;
    if (genislik >= 768) { expect(urun).toBeGreaterThan(tur * 1.5); expect(urun).toBeLessThan(tur * 2.5); }
    else expect(Math.abs(urun - tur)).toBeLessThan(2);

    await form.getByRole('button', { name: 'Partilere böl' }).click();
    await expect(form.getByText('Parti 1', { exact: true })).toBeVisible();
    await expect(olustur).toBeInViewport({ ratio: 1 });
    await expect.poll(() => form.locator('.tc-pencere-govde').evaluate((g) => g.scrollWidth - g.clientWidth), { message: 'pencere gövdesi yatay taşıyor' }).toBeLessThanOrEqual(0);
    expect(ag.hatalar).toEqual([]);
  });
}
