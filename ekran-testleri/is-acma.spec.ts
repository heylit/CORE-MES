import type { Locator, Page } from '@playwright/test';
import { isAcmaAramaCevabi, isAcmaCevabi, type IsAcmaCevabi } from '#paylasilan/sozlesme/is-acma.ts';
import { expect, test, yazi130 } from './ortak.ts';

// 5453: yeni emir, rework, telafi ve ek adımın tek penceresi. Hangi işin açıldığı sunucunundur; burada okuma sözleşmeye karşı doğrulanmış
// sabit cevaptan geçer (ortak veritabanı değişmez). Sınanan: seçim, düğmelerin görünürlüğü ve taşma.
test.use({ hesap: 'ornek.yonetici' });

const EMIR = { emirNo: 'MM-ORN-UZUN-0001', parcaNo: 'MM-ORN-PARCA-0001', parcaAd: 'ORN uzun adlı bağlantı parçası', adet: 20, durum: 'basladi', arsiv: false, ustEmirNo: null, siparis: { no: 'ORN-SIP-1', musteri: 'ORN Müşteri' } } as const;
const cevap = (id: number, ek: Partial<IsAcmaCevabi> = {}) => isAcmaCevabi.parse({
  emir: { ...EMIR, id, surum: 1 }, partiler: [], ekAdim: { yol: 'form', engel: null },
  rework: {
    yol: 'form', engel: null, nedenler: [{ kod: 'ORN-1', ad: 'ORN ölçü dışı' }], kayitlar: [
      { id: 1, adet: 2, opNo: 20, opAd: 'ORN frezeleme', neden: 'ORN ölçü dışı', karar: null, hedefEmir: { id: 900, emirNo: 'MM-ORN-UZUN-0001/1', surum: 1 }, reworkIsEmriId: 901, adimDolu: false, yazilanIs: null, oneri: null },
    ],
    adimlar: [{ isEmriId: 1, opNo: 10, ad: 'ORN tornalama', engel: 'Operasyon bitti.' }, { isEmriId: 2, opNo: 20, ad: 'ORN frezeleme', engel: null }],
  }, ...ek,
});
async function okumalar(page: Page, ek: Partial<IsAcmaCevabi> = {}) {
  await page.route(/\/api\/adimli-emirler\/\d+\/is-acma$/, (r) => r.fulfill({ json: cevap(Number(/(\d+)\/is-acma/.exec(r.request().url())![1]), ek) }));
  await page.route(/\/api\/adimli-emirler\/is-acma(\?.*)?$/, (r) => r.fulfill({ json: isAcmaAramaCevabi.parse({ emirler: [{ ...EMIR, id: 7 }], dahaVar: false }) }));
}
const tasmaz = (p: Locator) => expect.poll(() => p.locator('.tc-pencere-govde, .tc-isa-emir, .tc-ozf-ana').evaluateAll((l) => Math.max(...l.map((g) => g.scrollWidth - g.clientWidth))), { message: 'pencere gövdesi yatay taşıyor' }).toBeLessThanOrEqual(0);

for (const buyuk of [false, true]) {
  test(`listeden açılan pencerede iş ve emir seçilir; düğmeler her ölçüde görünür, taşma yok${buyuk ? ' (%130 yazı)' : ''}`, async ({ page, ag, ac }) => {
    test.skip(buyuk && page.viewportSize()!.width === 768, '%130 yazı 360 ve 1280 px');
    if (buyuk) await yazi130(page);
    await okumalar(page);
    await ac('/uretim-emirleri');
    await page.getByRole('button', { name: 'Yeni üretim emri' }).click();
    const pencere = page.getByRole('dialog');
    const isler = pencere.getByRole('group', { name: 'Ne açılacak' }).first();
    await expect(isler.getByRole('button')).toHaveCount(4);
    await expect(isler.getByRole('button', { name: /^Yeni emir/ })).toHaveAttribute('aria-pressed', 'true');
    await expect(pencere.getByRole('button', { name: 'Emri oluştur' })).toBeInViewport({ ratio: 1 });
    await tasmaz(pencere);

    await isler.getByRole('button', { name: /^Rework/ }).click();
    await expect(page.getByRole('dialog', { name: 'Rework aç' })).toBeVisible();
    await expect(pencere.getByRole('button', { name: 'Emri oluştur' })).toBeHidden();
    await pencere.getByRole('button', { name: 'Üretim emri', exact: true }).click();
    await page.getByRole('option', { name: /MM-ORN-UZUN-0001/ }).click();
    await expect(pencere.getByText(/2 adet hatalı parça kalite kararını bekliyor/)).toBeVisible();
    const ayir = pencere.getByRole('button', { name: 'Parçaları ayır, kaliteye gönder' });
    await expect(ayir).toBeInViewport({ ratio: 1 });
    await ayir.click();
    // Eksik alan kendi yerinde yazar ve ona gidilir; alt şerit onu örtmez.
    await expect(pencere.getByLabel(/^Hatalı adet/)).toBeFocused();
    await expect(pencere.getByLabel(/^Hatalı adet/)).toBeInViewport({ ratio: 1 });
    await expect(pencere.getByText('Adet en az 1 olan tam sayı olmalı.')).toBeInViewport({ ratio: 1 });
    await tasmaz(pencere);

    expect(ag.hatalar).toEqual([]);
    // Sunucunun reddi formun sonundadır; çizilince görünür yere kayar.
    const RET = 'ORN ret: emir başka yerde değişti.';
    await page.route(/\/api\/uretim-emirleri\/7\/hatali$/, (r) => r.fulfill({ status: 409, json: { kod: 'CAKISMA', mesaj: RET } }));
    await pencere.getByLabel(/^Hatalı adet/).fill('1');
    await pencere.getByLabel(/^Neden/).selectOption('ORN-1');
    await pencere.getByLabel(/^Parça sayıldı mı/).selectOption('hayir');
    await ayir.click();
    await expect(pencere.getByRole('alert').filter({ hasText: RET })).toBeInViewport({ ratio: 1 });
    expect(ag.yazmalar).toHaveLength(1);
  });
}

test('bölünmüş emirde parti sorulur; biten emirde ek adımın nedeni ve uygunsuzluk yolu yazar', async ({ page, ag, ac }) => {
  await okumalar(page, {
    partiler: [{ id: 8, emirNo: 'MM-ORN-UZUN-0001-P1', adet: 12, durum: 'planli' }], ekAdim: { yol: 'parti', engel: null },
    rework: { yol: 'uygunsuzluk', engel: 'Emir bitti; ürün stokta.', nedenler: [], kayitlar: [], adimlar: [] },
  });
  await ac('/uretim-emirleri/2?islem=ek');
  const pencere = page.getByRole('dialog', { name: 'Ek adım ekle' });
  await expect(pencere.getByLabel(/^Parti/)).toBeVisible();
  await expect(pencere.getByRole('button', { name: 'Ek adımı ekle' })).toHaveCount(0);
  await tasmaz(pencere);
  await pencere.getByRole('button', { name: /^Rework/ }).click();
  await page.getByRole('dialog', { name: 'Rework aç' }).getByRole('button', { name: 'Uygunsuzluk aç' }).click();
  await expect(page).toHaveURL(/\/kalite-merkezi\/uygunsuzluklar/);
  await expect(page.getByLabel(/^Parça no/)).toHaveValue('MM-ORN-PARCA-0001');
  expect(ag.yazmalar).toEqual([]);
  expect(ag.hatalar).toEqual([]);
});
