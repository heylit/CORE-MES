import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { ADRES, expect, test, yazi130 } from './ortak.ts';
import { kaydet, kayma, klavyeAcikGorunur, sigar } from './ozetli-form.ts';

// 5502 üçüncü dilim: "Yeni firma" ve kartın "Düzenle"si ortak özetli formda. Firmalar sentetiktir (ORN); Logo cevabı sahtedir.
const UZUN = 'Örnek Uluslararası Savunma Kaplama ve Boyama Sanayi Ticaret Limited Şirketi';
const pencere = (page: Page) => page.getByRole('dialog').last();
const bolum = (page: Page, ad: string) => pencere(page).locator('details').filter({ has: page.locator('summary > b', { hasText: ad }) });
const boyla = async (page: Page) => { const w = page.viewportSize()!.width; await page.setViewportSize(w === 1280 ? { width: 1280, height: 800 } : w === 768 ? { width: 768, height: 1024 } : { width: 360, height: 740 }); };
const formAc = async (page: Page, ac: (yol: string) => Promise<unknown>) => {
  await ac('/musteri-tedarikci?yeni=1');
  await expect(pencere(page).getByLabel(/^Firma adı/)).toBeFocused();
};
// Adlar "Örnek" ile başlar: listede örnek firmalardan sonra gelir, onları ilk sayfadan itmez.
const firmaAc = async (page: Page, ad: string) => {
  const c = await page.request.post(`${ADRES}/api/musteri-tedarikci/firmalar/ekle`, { headers: { 'istek-kimligi': randomUUID() }, data: { ad, tur: 'musteri', benzerOnay: true } });
  expect(c.status(), await c.text()).toBe(200);
  return (await c.json() as { firma: { id: number } }).firma.id;
};
const logoCevabi = (page: Page, ad: string) => page.route('**/api/musteri-tedarikci/logo-cari/ara?*', (r) => r.fulfill({ json: { durum: 'tamam', ileti: null, cariler: [
  { logoKayitNo: 1, kod: 'ORN-C-5502', ad, aktif: true, vergiNo: '1000000001', il: 'Kahramanmaraş', telefon: null, eslesme: null, alinamaz: null,
    oneri: { kod: 'ORN-C-5502', ad, tur: 'tedarikci', ulkeKodu: 'TR', vergiNo: '1000000001', vergiDairesi: null, adres: null, ilce: null, il: 'Kahramanmaraş', postaKodu: null, telefon: null, ePosta: null, logoCariKodu: 'ORN-C-5502' } }] } }));

test.describe('5502 Yeni firma', () => {
  test.use({ hesap: 'ornek.yonetici' });

  test('elle yaz, adresi yapıştır, Ctrl+Enter: kayıt yazılanla gider, kartı açılır', async ({ page, ac }) => {
    await formAc(page, ac);
    const ad = `Örnek Form ${randomUUID().slice(0, 8)}`;
    await page.keyboard.insertText(ad);
    await expect(kaydet(pencere(page))).toHaveText('Kaydet (1 eksik)');
    await page.keyboard.press('Enter');
    await expect(pencere(page).getByRole('checkbox', { name: 'Müşteri' })).toBeFocused();
    await page.keyboard.press('Space');
    await expect(kaydet(pencere(page))).toHaveText('Kaydet');
    await bolum(page, 'Adres ve konum').locator('summary').click();
    await pencere(page).getByLabel('Adresin tamamı').focus();
    await page.keyboard.insertText('Örnek Mah. 12. Sok. No: 5\n16120 Nilüfer/Bursa');
    await expect(pencere(page).getByLabel('İl', { exact: true })).toHaveValue('Bursa');
    const [istek] = await Promise.all([page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/firmalar/ekle')), page.keyboard.press('Control+Enter')]);
    expect(istek.postDataJSON()).toMatchObject({ ad, tur: 'musteri', adres: 'Örnek Mah. 12. Sok. No: 5', ilce: 'Nilüfer', il: 'Bursa', postaKodu: '16120' });
    await expect(page.getByRole('dialog', { name: ad })).toBeVisible();
  });

  // Eski formun aynı boydaki kaydırması (px): bugünkünden uzayan form geçmez.
  const ESKI: Record<number, readonly [bos: number, hepsi: number]> = { 1280: [0, 1312], 768: [0, 1790], 360: [81, 3813] };
  test('form hiçbir ekranda eskisinden uzun değildir; bütün bölümler açıkken de', async ({ page, ac }) => {
    await boyla(page);
    await formAc(page, ac);
    const [bos, hepsi] = ESKI[page.viewportSize()!.width]!;
    expect(await kayma(pencere(page))).toBeLessThanOrEqual(bos);
    await pencere(page).getByRole('checkbox', { name: 'Tedarikçi' }).check();
    expect(await kayma(pencere(page))).toBeLessThanOrEqual(bos);
    for (const s of await pencere(page).locator('summary').all()) await s.click();
    await expect(pencere(page).getByRole('checkbox', { name: 'Üretim', exact: true })).toBeVisible();
    expect(await kayma(pencere(page))).toBeLessThanOrEqual(hepsi);
    await expect(kaydet(pencere(page))).toBeInViewport({ ratio: 1 });
  });

  for (const buyuk of [false, true]) test(`kayıtlı firma ve Logo önerisi, uzun ünvan ve hatalar kesilmez${buyuk ? ' (yazı %130)' : ''}`, async ({ page, ac }) => {
    if (buyuk) await yazi130(page);
    const ek = randomUUID().slice(0, 8);
    await firmaAc(page, `${UZUN} ${ek}`);
    await logoCevabi(page, `${UZUN} Logo`);
    await formAc(page, ac);
    const ad = pencere(page).getByLabel(/^Firma adı/);
    await ad.fill(`${UZUN} ${ek}`);
    await ad.evaluate((e) => { e.setAttribute('data-kayan', ''); });
    await expect(pencere(page).getByText('Kayıtlı', { exact: true }).first()).toBeVisible();
    await sigar(page, pencere(page));
    await pencere(page).getByRole('button', { name: /Logo: Bilgileri al$/ }).click();
    await expect(pencere(page).getByLabel('İl', { exact: true })).toHaveValue('Kahramanmaraş');
    for (const s of await pencere(page).locator('summary').all()) await s.click();
    await expect(pencere(page).getByLabel('Kod', { exact: true })).toHaveValue('ORN-C-5502');
    await pencere(page).getByLabel('Enlem').fill('41.0');
    await bolum(page, 'Adres ve konum').locator('summary').click();
    await kaydet(pencere(page)).click();
    await expect(pencere(page).getByText('Enlem ile boylam birlikte girilir.')).toBeInViewport();
    await sigar(page, pencere(page));
  });

  test('düzenleme aynı düzendedir: özet satırı bölümü açar, Vazgeç karta döner, kayıt sürümle gider', async ({ page, ac }) => {
    await boyla(page);
    const ad = `Örnek Düzen ${randomUUID().slice(0, 8)}`;
    await ac(`/musteri-tedarikci?firma=${String(await firmaAc(page, ad))}`);
    await page.locator('[data-duzenle]').click();
    await expect(page.getByRole('dialog', { name: `Düzenle: ${ad}` })).toBeVisible();
    expect(await kayma(pencere(page))).toBeLessThanOrEqual(page.viewportSize()!.width === 360 ? 60 : 0);
    if (page.viewportSize()!.width === 1280) {
      await pencere(page).getByRole('complementary', { name: 'Özet' }).getByRole('button', { name: /^Sektör/ }).click();
      await expect(pencere(page).getByRole('checkbox', { name: 'Savunma' })).toBeFocused();
    }
    await pencere(page).getByRole('button', { name: 'Vazgeç' }).click();
    await expect(page.getByRole('dialog', { name: ad, exact: true })).toBeVisible();
    await page.locator('[data-duzenle]').click();
    await pencere(page).getByLabel('Telefon').fill('0999 000 00 02');
    await kaydet(pencere(page)).click();
    await expect(page.getByRole('dialog', { name: ad, exact: true })).toBeVisible();
    await expect(pencere(page).getByText('0999 000 00 02').first()).toBeVisible();
  });

  test('klavye açık telefonda her kutu ve Kaydet ekranda kalır', async ({ page, ac }) => {
    test.skip(page.viewportSize()!.width !== 360, 'telefon boyları');
    await formAc(page, ac);
    for (const s of await pencere(page).locator('summary').all()) await s.click();
    for (const [width, height] of [[360, 414], [277, 319]] as const) { await page.setViewportSize({ width, height }); await klavyeAcikGorunur(pencere(page)); }
  });
});
