import type { Route } from '@playwright/test';
import { telafiAcCevabi, telafiDurumuCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { expect, test } from './ortak.ts';

// 4322 a: emir sayfasında "İşlemler > Telafi emri aç", pencere ve telafi bağı satırı. Sayım sunucunundur; burada okuma ve açılış
// sabit cevaptan geçer (ortak veritabanı değişmez), cevaplar sözleşmeye karşı doğrulanır.
test.use({ hesap: 'ornek.yonetici' });

const idOku = (r: Route) => Number(/\/adimli-emirler\/(\d+)/.exec(new URL(r.request().url()).pathname)?.[1]);

test('emir sayfası: "Telafi emri aç" önerilen adetle açar, fazlası onay ister; bağ satırı açılan telafiyi gösterir', async ({ page, ag, ac }) => {
  let acilan: unknown = null;
  await page.route(/\/api\/adimli-emirler\/\d+\/telafi$/, (r) => {
    const id = idOku(r);
    return r.fulfill({ json: telafiDurumuCevabi.parse({
      kaynak: { id, emirNo: 'MM-ORN-KAYNAK' }, hurda: 3, red: 2, fazla: 0, onceki: acilan === null ? 0 : 5, onerilen: acilan === null ? 5 : 0,
      teslim: '2027-03-10', kuruldaki: 0, engel: null, telafiKaynagi: null,
      telafiler: acilan === null ? [] : [{ id: 900001, emirNo: 'MM-ORN-TELAFI', adet: 5, durum: 'planli' }],
    }) });
  });
  await page.route(/\/api\/adimli-emirler\/\d+\/telafi-ac$/, async (r) => {
    acilan = r.request().postDataJSON();
    await r.fulfill({ json: telafiAcCevabi.parse({ uretimEmriId: 900001, emirNo: 'MM-ORN-TELAFI' }) });
  });
  await ac('/uretim-emirleri');
  await page.getByRole('button', { name: 'Filtre', exact: true }).click();
  await page.getByRole('group', { name: 'Filtre', exact: true }).getByRole('button', { name: /^Planlı \d+$/ }).click();
  await page.keyboard.press('Escape');
  await page.getByRole('table', { name: 'Üretim emirleri' }).getByRole('link', { name: /^MM-ORN-/ }).first().click();
  await expect(page.getByRole('group', { name: 'Emrin özeti' })).toBeVisible();
  await page.locator('.tc-emir-ust-sag').first().getByRole('button', { name: /işlemleri$/ }).click();
  await page.getByRole('menuitem', { name: 'Telafi emri aç' }).click();
  const pencere = page.getByRole('dialog', { name: 'Telafi emri aç' });
  await expect(pencere.getByText(/^MM-ORN-KAYNAK emrinde/)).toBeVisible();
  await expect(pencere.getByText('Hurda 3')).toBeVisible();
  await expect(pencere.getByLabel('Adet', { exact: true })).toHaveValue('5');
  await expect(pencere.getByLabel('Teslim')).toHaveValue('2027-03-10');
  // Önerilenden fazlası onay kutusu ister; kutu işaretlenmeden gönderilmez.
  await pencere.getByLabel('Adet', { exact: true }).fill('7');
  await pencere.getByRole('button', { name: 'Telafi emrini aç' }).click();
  await expect(pencere.getByText('Önerilenden fazla adet için onay kutusunu işaretleyin.')).toBeVisible();
  expect(acilan).toBeNull();
  await pencere.getByLabel('Adet', { exact: true }).fill('5');
  await expect(pencere.getByRole('checkbox')).toHaveCount(0);
  // Pencere telefonda da ekrandan taşmaz.
  const [pk, gk] = await Promise.all([pencere.boundingBox(), page.locator('body').boundingBox()]);
  expect(pk!.x + pk!.width).toBeLessThanOrEqual(gk!.x + gk!.width + 1);
  await pencere.getByRole('button', { name: 'Telafi emrini aç' }).click();
  await expect(pencere).toHaveCount(0);
  expect(acilan).toEqual({ adet: 5, teslim: '2027-03-10', fazlaOnay: false });
  const bag = page.getByLabel('Telafi bağı');
  await expect(bag).toContainText('Telafi emirleri: MM-ORN-TELAFI 5 adet');
  await expect(bag.getByRole('link', { name: 'MM-ORN-TELAFI' })).toHaveAttribute('href', '/uretim-emirleri/900001');
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  expect(ag.hatalar).toEqual([]);
});
