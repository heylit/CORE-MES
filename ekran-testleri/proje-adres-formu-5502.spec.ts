import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { ADRES, expect, tasmaOlc, test, yazi130 } from './ortak.ts';

// 5502 ikinci dilim: "Yeni proje" ve "Adres ekle" ortak özetli formda. Proje cevapları sentetiktir (ORN-); adres gerçekten kaydedilir.
const UZUN = 'Örnek Uluslararası Savunma Kaplama ve Boyama Sanayi Ticaret Limited Şirketi';
const SIPARISLER = [
  { id: 12, no: 'SP-ORN-0094', firmaAd: 'Örnek Makina Ltd. Şti.', termin: '2027-03-01' }, { id: 11, no: 'SP-ORN-0091', firmaAd: 'Örnek Havacılık Sanayi A.Ş.', termin: '2027-02-15' },
  { id: 13, no: 'SP-ORN-0095', firmaAd: UZUN, termin: '2027-03-11' }, { id: 14, no: 'SP-ORN-0096', firmaAd: 'Örnek Makina Ltd. Şti.', termin: null },
];
const pencere = (page: Page) => page.getByRole('dialog', { name: /^(Yeni proje|Adres ekle|Düzenle)/ });
const alanlar = (page: Page) => pencere(page).locator('.tc-ozf-ana');
const kaydet = (page: Page) => pencere(page).getByRole('button', { name: /^Kaydet/ });
const kayma = (page: Page) => alanlar(page).evaluate((e) => e.scrollHeight - e.clientHeight);
// Kutusuna ya da ekrana sığmayan yazı: pencere kendi içinde kırptığı için belge ölçüsü bunu göstermez.
// Uzun proje adı ve sokak adresi tek satırlık kutuda kayar: `data-kayan` onları ayırır; ad özette kesilmeden okunur.
const kesilenler = (page: Page) => pencere(page).evaluate((p) => [...p.querySelectorAll<HTMLElement>('input:not([type=radio], [data-kayan]), button, label, b, small, em, span, h2, h3, p')].filter((e) => {
  const k = e.getBoundingClientRect();
  return k.width > 1 && ((e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline') || k.right > window.innerWidth + 1);
}).map((e) => `${e.tagName}: ${(e instanceof HTMLInputElement ? e.value : e.textContent ?? '').slice(0, 40)}`));
const sigar = async (page: Page) => {
  expect(await kesilenler(page)).toEqual([]);
  expect(await alanlar(page).evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await expect(kaydet(page)).toBeInViewport({ ratio: .99 });
};
// Yazılan kutu ve Kaydet, klavye açıkken de ekranda kalır.
const klavyeAcikGorunur = async (page: Page) => {
  for (const kutu of await alanlar(page).locator('input:not([type=radio], [type=checkbox]), select, textarea').all()) {
    if (!await kutu.isVisible()) continue;
    await kutu.focus();
    await expect(kutu).toBeInViewport({ ratio: 1 });
    await expect(kaydet(page)).toBeInViewport({ ratio: 1 });
  }
};
const KLAVYELI = [[360, 414], [277, 319]] as const;

interface Gelen { govde: Record<string, unknown>; kimlik: string | undefined }
async function projeAc(page: Page, ac: (yol: string) => Promise<unknown>, ret: () => number = () => 409) {
  const gelenler: Gelen[] = [], json = (yol: RegExp, g: unknown) => page.route(yol, (r) => r.fulfill({ json: g }));
  await page.route(/\/api\/projeler$/, async (r) => {
    if (r.request().method() !== 'POST') { await r.fallback(); return; }
    gelenler.push({ govde: r.request().postDataJSON() as Record<string, unknown>, kimlik: r.request().headers()['istek-kimligi'] });
    const durum = ret();
    await r.fulfill({ status: durum, json: durum === 200 ? { id: 990001, kod: '26-ORN-001', ad: 'ORN', durum: 'aktif' } : { kod: 'CAKISMA', mesaj: 'ORN sunucu kabul etmedi.' } });
  });
  await json(/\/api\/projeler\/siparis-secenekleri/, { siparisler: SIPARISLER });
  await json(/\/api\/projeler\/siparis\/\d+/, { projeler: [] });
  await json(/\/api\/projeler\/firma-secenekleri/, { firmalar: [{ id: 1, ad: 'Örnek Havacılık Sanayi A.Ş.', kod: 'ORN' }, { id: 2, ad: UZUN, kod: 'ORU' }] });
  await json(/\/api\/projeler\/sablon-secenekleri/, { sablonlar: [{ id: 1, ad: 'Seri parça', varsayilan: true, gorevSayisi: 14, hazirlikSayisi: 5 }] });
  await json(/\/api\/firma-kodlari/, { firmaKodlari: [{ id: 1, kod: 'ORA', ad: 'Örnek Atölye A', varsayilan: true, aktif: true, surum: 1 }] });
  await ac('/projeler?yeni=1');
  await expect(siparis(page, 'SP-ORN-0091')).toBeVisible();
  return gelenler;
}
const siparis = (page: Page, no: string) => pencere(page).getByRole('button', { name: new RegExp(`^${no}`) });
const kategori = async (page: Page, kod: string, ad: RegExp) => {
  if (page.viewportSize()!.width < 768) await pencere(page).getByLabel(/^Kategori/).selectOption(kod);
  else await pencere(page).getByRole('radio', { name: ad }).check();
};

test.describe('5502 Yeni proje', () => {
  test.use({ hesap: 'ornek.yonetici' });

  test('siparişe bir dokunuş ve Ctrl+Enter: müşteri, ad ve bitiş siparişten dolar, kayıt gider', async ({ page, ac }) => {
    const gelenler = await projeAc(page, ac);
    await siparis(page, 'SP-ORN-0091').click();
    await expect(pencere(page).getByLabel(/^Ad/)).toHaveValue('Örnek Havacılık SP-ORN-0091');
    await expect(pencere(page).getByRole('textbox', { name: 'Bitiş' }).or(pencere(page).getByLabel('Bitiş', { exact: true }))).toHaveValue('2027-02-15');
    await expect(kaydet(page)).toHaveText('Kaydet');
    await page.keyboard.press('Control+Enter');
    await expect(pencere(page).getByText('ORN sunucu kabul etmedi.')).toBeInViewport({ ratio: 1 });
    expect(gelenler.map((g) => g.govde)).toEqual([expect.objectContaining({ kategori: 'PRJ', siparisId: 11, firmaId: null, ad: 'Örnek Havacılık SP-ORN-0091', bitis: '2027-02-15', baslangic: null })]);
  });

  // Eski formun aynı boydaki kaydırması (px): bugünkünden uzayan form geçmez.
  const ESKI: Record<number, readonly [bos: number, siparisli: number]> = { 1280: [54, 225], 768: [0, 1], 360: [371, 584] };
  test('form hiçbir ekranda eskisinden uzun değildir, Kaydet kaydırmadan basılır', async ({ page, ac }) => {
    await page.setViewportSize(({ 1280: { width: 1280, height: 800 }, 768: { width: 768, height: 1024 } } as Record<number, { width: number; height: number }>)[page.viewportSize()!.width] ?? { width: 360, height: 740 });
    await projeAc(page, ac);
    const [bos, siparisli] = ESKI[page.viewportSize()!.width]!;
    expect(await kayma(page)).toBeLessThanOrEqual(bos);
    await expect(kaydet(page)).toBeInViewport({ ratio: 1 });
    await siparis(page, 'SP-ORN-0091').click();
    expect(await kayma(page)).toBeLessThanOrEqual(siparisli);
  });

  for (const buyuk of [false, true]) test(`uzun ünvan, bütün alanlar ve hatalar kesilmez, yana taşmaz${buyuk ? ' (yazı %130)' : ''}`, async ({ page, ac }) => {
    if (buyuk) await yazi130(page);
    await projeAc(page, ac);
    await kaydet(page).click();
    await expect(pencere(page).getByText('Sipariş ya da kategori seçin.')).toBeVisible();
    await sigar(page);
    await kategori(page, 'PRJ', /^Müşteri/);
    await pencere(page).getByRole('button', { name: 'Müşteri', exact: true }).click();
    await page.getByRole('option', { name: /Uluslararası/ }).click();
    await pencere(page).locator('summary').click();
    await pencere(page).getByLabel('Bütçe').fill('12345678,90');
    await sigar(page);
    await pencere(page).getByRole('button', { name: 'Sipariş', exact: true }).click();
    await page.getByRole('option', { name: /SP-ORN-0095/ }).click();
    const ad = 'Örnek Uluslararası Savunma Kaplama ve… SP-ORN-0095';
    await expect(pencere(page).getByLabel(/^Ad/)).toHaveValue(ad);
    await expect(pencere(page).locator('.tc-ozf-sonuc').getByText(ad)).toBeInViewport({ ratio: 1 });
    await pencere(page).getByLabel(/^Ad/).evaluate((e) => { e.setAttribute('data-kayan', ''); });
    await sigar(page);
  });

  test('hazır siparişler geç gelince kategori yerinden kaymaz', async ({ page, ac }) => {
    let birak: () => void = () => {};
    const bekle = new Promise<void>((r) => { birak = r; });
    await projeAc(page, async (yol) => {
      await page.route(/siparis-secenekleri\?bagsiz=1/, async (r) => { await bekle; await r.fulfill({ json: { siparisler: SIPARISLER.map((s) => ({ ...s, firmaAd: 'Örnek Makina Ltd. Şti.' })) } }); });
      await ac(yol);
      const kutu = pencere(page).getByRole(page.viewportSize()!.width < 768 ? 'combobox' : 'radiogroup', { name: /^Kategori/ });
      await expect(pencere(page).getByRole('group', { name: 'Siparişler geliyor' })).toHaveCount(1);
      const once = (await kutu.boundingBox())!.y;
      birak();
      await expect(siparis(page, 'SP-ORN-0091')).toBeVisible();
      expect(Math.abs((await kutu.boundingBox())!.y - once)).toBeLessThanOrEqual(2);
    });
  });

  test('klavye açık telefonda her kutu ve Kaydet ekranda kalır', async ({ page, ac }) => {
    test.skip(page.viewportSize()!.width !== 360, 'telefon boyları');
    await projeAc(page, ac);
    for (const [width, height] of KLAVYELI) { await page.setViewportSize({ width, height }); await klavyeAcikGorunur(page); }
  });

  test('kategori klavyeyle seçilir; iç kategoride sipariş seçilince kategori müşteri olur, genel işareti kalkar', async ({ page, ac }) => {
    test.skip(page.viewportSize()!.width < 768, 'telefonda açılır liste');
    const gelenler = await projeAc(page, ac, () => 200);
    await pencere(page).getByRole('radio', { name: /^Müşteri/ }).focus();
    for (let i = 0; i < 3; i += 1) await page.keyboard.press('ArrowRight');
    await expect(pencere(page).getByRole('radio', { name: /^Üretim ve fabrika/ })).toBeChecked();
    await pencere(page).getByRole('checkbox', { name: /Yıllık genel proje/ }).check();
    await siparis(page, 'SP-ORN-0094').click();
    await expect(pencere(page).getByRole('checkbox', { name: /Yıllık genel proje/ })).toHaveCount(0);
    await kaydet(page).click();
    await expect(pencere(page)).toHaveCount(0);
    expect(gelenler[0]!.govde).toMatchObject({ kategori: 'PRJ', genel: false, siparisId: 12 });
  });

  test('sipariş aramasında cevap gelmeden Enter eski listeden seçmez', async ({ page, ac }) => {
    await projeAc(page, ac);
    let birak: () => void = () => {};
    const bekle = new Promise<void>((r) => { birak = r; });
    await page.route(/siparis-secenekleri\?ara=0096/, async (r) => { await bekle; await r.fulfill({ json: { siparisler: SIPARISLER.slice(3) } }); });
    await pencere(page).getByRole('button', { name: 'Sipariş', exact: true }).click();
    await page.keyboard.type('0096');
    await expect(page.getByText('Aranıyor…')).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(pencere(page).getByLabel(/^Ad/)).toHaveValue('');
    birak();
    await expect(page.getByRole('option', { name: /SP-ORN-0096/ })).toBeVisible();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(pencere(page).getByLabel(/^Ad/)).toHaveValue('Örnek Makina SP-ORN-0096');
  });

  test('ret sonrası yazılanlar durur, odak yerine döner; ikinci Kaydet aynı kimlikle gider', async ({ page, ac }) => {
    let durum = 409;
    const gelenler = await projeAc(page, ac, () => durum);
    await kategori(page, 'IDR', /^İdari/);
    const ad = pencere(page).getByLabel(/^Ad/);
    await ad.fill('ORN kira');
    await page.keyboard.press('Control+Enter');
    await expect(pencere(page).getByText('ORN sunucu kabul etmedi.')).toBeInViewport({ ratio: 1 });
    await expect(ad).toBeFocused();
    await expect(ad).toHaveValue('ORN kira');
    durum = 200;
    await kaydet(page).click();
    await expect(pencere(page)).toHaveCount(0);
    expect(gelenler.map((g) => g.govde.ad)).toEqual(['ORN kira', 'ORN kira']);
    expect(gelenler[1]!.kimlik).toBe(gelenler[0]!.kimlik);
  });
});

test.describe('5502 Adres ekle', () => {
  test.use({ hesap: 'ornek.yonetici' });
  // Her koşu kendi firmasını açar: boylar aynı anda koşar, ortak firma sürüm çakışması verirdi.
  const adresAc = async (page: Page, ac: (yol: string) => Promise<unknown>) => {
    const c = await page.request.post(`${ADRES}/api/musteri-tedarikci/firmalar/ekle`, { headers: { 'istek-kimligi': randomUUID() }, data: { ad: `${UZUN} ${randomUUID().slice(0, 8)}`, tur: 'musteri' } });
    expect(c.status(), await c.text()).toBe(200);
    await ac(`/musteri-tedarikci?firma=${String((await c.json() as { firma: { id: number } }).firma.id)}`);
    await page.getByRole('button', { name: 'Adres ekle' }).click();
    await expect(pencere(page).getByLabel('Adresin tamamı')).toBeFocused();
  };

  test('yapıştır ve Ctrl+Enter: parçalar kutularına ayrılır, adres kaydedilir ve düzenlemede aynı gelir', async ({ page, ac }) => {
    await adresAc(page, ac);
    // Eski form telefonda 127 px kayıyordu.
    expect(await kayma(page)).toBeLessThanOrEqual(page.viewportSize()!.width === 360 ? 127 : 0);
    await page.keyboard.insertText('Örnek Mah. 12. Sok. No: 5\n16120 Nilüfer/Bursa');
    await expect(pencere(page).getByLabel('Adres', { exact: true })).toHaveValue('Örnek Mah. 12. Sok. No: 5');
    await sigar(page);
    const [istek] = await Promise.all([page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/adresler/ekle')), page.keyboard.press('Control+Enter')]);
    expect(istek.postDataJSON()).toMatchObject({ tur: 'teslim', ad: 'Teslim, Nilüfer', adres: 'Örnek Mah. 12. Sok. No: 5', ilce: 'Nilüfer', il: 'Bursa', postaKodu: '16120', enlem: null, boylam: null });
    await expect(pencere(page)).toHaveCount(0);
    await expect(page.getByText('Teslim, Nilüfer').first()).toBeVisible();
  });

  test('yazı %130 ve klavye açık: kesilme yok, yazılan kutu ve Kaydet ekranda', async ({ page, ac }) => {
    await yazi130(page);
    await adresAc(page, ac);
    await page.keyboard.insertText('Örnek Organize Sanayi Bölgesi Uzun Bulvarı No: 1245 Kat 3 16500 Mustafakemalpaşa/Bursa');
    await pencere(page).getByLabel('İl', { exact: true }).fill('Kahramanmaraş');
    await pencere(page).getByLabel('Adres', { exact: true }).evaluate((e) => { e.setAttribute('data-kayan', ''); });
    await pencere(page).locator('summary').click();
    await pencere(page).getByLabel('Enlem').fill('41.0');
    await kaydet(page).click();
    await expect(pencere(page).getByText('Enlem ile boylam birlikte girilir.')).toBeVisible();
    await sigar(page);
    if (page.viewportSize()!.width !== 360) return;
    await page.setViewportSize({ width: 360, height: 414 });
    await klavyeAcikGorunur(page);
  });
});
