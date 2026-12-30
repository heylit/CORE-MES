import type { Locator, Page } from '@playwright/test';
import { expect, test, yazi130 } from './ortak.ts';

// 4283, 5691: yeni üretim emri ortak özetli formdur. "Emri oluştur" her ölçüde görünür, eksikler kendi alanının altında yazar; ürün, emir
// türü, rota ve proje birlikte üsttedir, proje listesi ekrandan taşmaz. Proje seçenekleri uydurma ORN- cevaptır (tohumda proje yok).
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

const yatayTasma = (form: Locator) => form.locator('.tc-pencere-govde, .tc-ozf-ana, .tc-ozf-kart').evaluateAll((l) => Math.max(...l.map((x) => x.scrollWidth - x.clientWidth)));

for (const buyuk of [false, true]) {
  test(`yeni emir formu: düğme, eksikler, proje listesi ve bölme${buyuk ? ' (%130 yazı)' : ''}`, async ({ page, ag, ac }) => {
    const genislik = page.viewportSize()!.width;
    test.skip(buyuk && genislik !== 360, '%130 yazı yalnız 360 px');
    if (buyuk) await yazi130(page);
    const form = await formAc(page, ac);
    const olustur = form.getByRole('button', { name: /^Emri oluştur/ });
    const secici = (ad: string) => form.getByRole('button', { name: ad, exact: true });
    await expect(olustur).toHaveText('Emri oluştur (2 eksik)');
    await expect(olustur).toBeInViewport({ ratio: 1 });
    if (genislik >= 1280) expect((await form.boundingBox())!.width).toBeGreaterThan(1000);
    await expect(secici('Proje')).toBeDisabled();
    await expect(secici('Proje')).toHaveText('Önce ürün seçin');

    await olustur.click();
    await expect(form.getByText('Ürün seçin.', { exact: true })).toBeInViewport({ ratio: 1 });
    await expect(secici('Ürün')).toBeFocused();
    // Boş zorunlu seçicide Enter listeyi açar.
    await page.keyboard.press('Enter');
    await expect(page.getByRole('listbox', { name: 'Ürün' })).toBeVisible();
    await page.keyboard.press('Escape');
    await urunSec(page, form);
    await expect(secici('Proje')).toHaveText('Proje seçin');
    await olustur.click();
    await expect(form.getByText('Proje seçin.', { exact: true })).toBeInViewport({ ratio: 1 });
    await expect(secici('Proje')).toBeFocused();
    expect(ag.yazmalar).toEqual([]);

    // Ürün, tür, rota ve proje birlikte görünür; geniş ekranda miktar ve tarihler de kaydırmadan.
    const birlikte = [secici('Ürün'), form.getByRole('combobox', { name: 'Emir türü' }), form.getByLabel('Rota', { exact: true }), secici('Proje')];
    for (const alan of birlikte) await expect(alan).toBeInViewport({ ratio: 1 });
    if (genislik >= 768) {
      for (const ad of ['Miktar', 'Başlangıç', 'Teslim']) await expect(form.getByLabel(new RegExp(`^${ad}`)).first()).toBeInViewport({ ratio: 1 });
      expect(await form.locator('.tc-ozf-ana').evaluate((x) => x.scrollTop)).toBe(0);
    }

    // Proje listesi ekrandan taşmaz, yazısı kesilmez.
    await secici('Proje').click();
    const liste = page.getByRole('listbox', { name: 'Proje' });
    await expect(liste.getByRole('option')).toHaveCount(2);
    const kutu = (await liste.boundingBox())!;
    expect(kutu.x).toBeGreaterThanOrEqual(0);
    expect(kutu.x + kutu.width).toBeLessThanOrEqual(genislik);
    expect(await liste.getByRole('option').evaluateAll((l) => Math.max(...l.flatMap((x) => [x, ...x.children]).map((x) => (x.clientWidth === 0 ? 0 : x.scrollWidth - x.clientWidth))))).toBeLessThanOrEqual(0);
    await liste.getByRole('option').first().click();
    await secici('Sipariş satırı').click();
    await page.getByRole('listbox', { name: 'Sipariş satırı' }).getByRole('option').first().click();
    await expect(form.getByRole('textbox', { name: 'Miktar', exact: true })).toHaveValue('250');
    await expect(olustur).toHaveText('Emri oluştur');

    // Alttaki alanın hatası alt çubuğun arkasında kalmaz.
    await form.getByLabel(/^Teslim/).fill('');
    await olustur.click();
    await expect(form.getByText('Teslim tarihini girin.')).toBeInViewport({ ratio: 1 });
    await expect(form.getByLabel(/^Teslim/)).toBeFocused();

    const bolme = form.locator('details', { hasText: 'Bölme' });
    await expect(bolme.locator('summary')).toContainText('Tek emir');
    await bolme.locator('summary').click();
    await form.getByRole('button', { name: 'Partilere böl' }).click();
    await expect(form.getByText('Parti 1', { exact: true })).toBeVisible();
    await expect(olustur).toBeInViewport({ ratio: 1 });
    await expect.poll(() => yatayTasma(form), { message: 'form yatay taşıyor' }).toBeLessThanOrEqual(0);
    expect(ag.yazmalar).toEqual([]);
    expect(ag.hatalar).toEqual([]);
  });
}
