import type { Page } from '@playwright/test';
import { expect, tasmaOlc, test, yazi130 } from './ortak.ts';

// 5463: projede ürünün onaylı siparişi yoksa form satır istemez, siparişe bağlanmayacağını söyler ve emri projeyle açar. Proje seçenekleri ve
// açılış cevabı ORN- uydurmadır, emir yazılmaz: açılan emir ortak veritabanında kalır, emir sayan öteki testleri bozardı. Sunucunun satırsız
// emri kabulü ve taslak siparişte reddi siparis-satiri.test.ts'tedir.
test.use({ hesap: 'ornek.yonetici' });

const SIPARISSIZ = 'Bu projede bu ürünün onaylı siparişi yok. Emir projeye bağlanır, siparişe bağlanmaz.';
const RET = 'Projenin siparişinin onayı geri alındı; sipariş yeniden onaylanınca emir açılır.';
// Açılış cevabı örnek verideki bir emri gösterir: pencere kapanınca onun sayfası açılır.
const ACILAN = 2;
const SECENEK = {
  projeZorunlu: true, revizyon: null, rotasizAcik: true,
  projeler: [
    { id: 901, kod: 'ORN-PRJ-01', ad: 'ORN proje bir', satirlar: [{ id: 9101, siparisNo: 'ORN-SIP-1', satirNo: 1, adet: '80', termin: '2031-01-08', acikEmirAdedi: '0', partiler: [] }] },
    { id: 902, kod: 'ORN-PRJ-02', ad: 'ORN proje iki', satirlar: [] },
  ],
};

async function sec(page: Page, alan: string, metin?: string): Promise<void> {
  await page.getByRole('dialog', { name: 'Yeni üretim emri' }).getByRole('button', { name: alan, exact: true }).click();
  const secenekler = page.getByRole('listbox', { name: alan }).getByRole('option');
  await (metin === undefined ? secenekler : secenekler.filter({ hasText: metin })).first().click();
}

async function formAc(page: Page, ac: (yol: string) => Promise<void>, proje: string, ret = false) {
  const acilislar: unknown[] = [];
  await page.route('**/api/adimli-emirler/acilis-secenekleri**', (r) => r.fulfill({ json: SECENEK }));
  await page.route('**/api/rota/revizyonlar/*/emre-kopyala', async (r) => {
    acilislar.push(r.request().postDataJSON());
    await (ret ? r.fulfill({ status: 409, json: { kod: 'CAKISMA', mesaj: RET } }) : r.fulfill({ json: { uretimEmriId: ACILAN, isEmriIdleri: [1] } }));
  });
  await ac('/uretim-emirleri?yeni=1');
  const form = page.getByRole('dialog', { name: 'Yeni üretim emri' });
  await sec(page, 'Ürün');
  await sec(page, 'Proje', proje);
  await form.getByRole('textbox', { name: 'Miktar', exact: true }).fill('7');
  return { form, acilislar, olustur: form.getByRole('button', { name: 'Emri oluştur' }) };
}

for (const buyuk of [false, true]) {
  test(`siparişi olmayan proje: form söyler, satır istemez, emir satırsız açılır${buyuk ? ' (%130 yazı)' : ''}`, async ({ page, ac, ag }) => {
    test.skip(buyuk && page.viewportSize()!.width !== 360, '%130 yazı yalnız 360 px');
    if (buyuk) await yazi130(page);
    const { form, acilislar, olustur } = await formAc(page, ac, 'ORN-PRJ-02');
    const not = form.getByText(SIPARISSIZ);
    await not.scrollIntoViewIfNeeded();
    await expect(not).toBeInViewport({ ratio: 1 });
    await expect(form.getByRole('button', { name: 'Sipariş satırı', exact: true })).toHaveCount(0);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await expect.poll(() => form.locator('.tc-pencere-govde').evaluate((g) => g.scrollWidth - g.clientWidth), { message: 'pencere gövdesi yatay taşıyor' }).toBeLessThanOrEqual(0);
    await olustur.click();
    await expect(form).toHaveCount(0);
    expect(acilislar).toEqual([expect.objectContaining({ projeId: 902, adet: 7 })]);
    expect(acilislar[0]).not.toHaveProperty('siparisSatiriId');
    expect(ag.hatalar).toEqual([]);
  });
}

test('tek satırlı proje: siparişsiz notu yok, emir gösterilen satıra açılır', async ({ page, ac, ag }) => {
  const { form, acilislar, olustur } = await formAc(page, ac, 'ORN-PRJ-01');
  await expect(form.getByText(SIPARISSIZ)).toHaveCount(0);
  await olustur.click();
  await expect(form).toHaveCount(0);
  expect(acilislar).toEqual([expect.objectContaining({ projeId: 901, siparisSatiriId: 9101, adet: 7 })]);
  expect(ag.hatalar).toEqual([]);
});

test('sunucu reddederse nedeni görünür, form dolu kalır', async ({ page, ac }) => {
  const { form, olustur } = await formAc(page, ac, 'ORN-PRJ-02', true);
  await olustur.click();
  await expect(page.getByRole('region', { name: 'Bildirimler' }).getByText(RET)).toBeInViewport();
  // Bildirim kaybolur: neden formda da, kaydırmadan görünür yerde durur.
  await expect(form.getByRole('alert').getByText(RET)).toBeInViewport({ ratio: 1 });
  await expect(form.getByRole('textbox', { name: 'Miktar', exact: true })).toHaveValue('7');
  await expect(form.getByRole('button', { name: 'Proje', exact: true })).toContainText('ORN-PRJ-02');
});
