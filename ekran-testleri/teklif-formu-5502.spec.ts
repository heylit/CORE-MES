import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { ADRES, expect, tasmaOlc, test, yazi130 } from './ortak.ts';

// 5502: yeni teklif ve teklif düzenleme ortak özetli formda, sayfanın kendisinde. Yazılanlar ORN-.
const kaydet = (page: Page) => page.locator('.tc-ozf button[type=submit]');
const boyla = async (page: Page) => { const w = page.viewportSize()!.width; await page.setViewportSize(w === 1280 ? { width: 1280, height: 800 } : w === 768 ? { width: 768, height: 1024 } : { width: 360, height: 740 }); };
const formBoyu = (page: Page) => page.locator('.tc-ozf').evaluate((e) => Math.round(e.getBoundingClientRect().height));
const yeniForm = async (page: Page, ac: (yol: string) => Promise<unknown>) => { await ac('/siparisler/teklifler?yeni=1'); await expect(page.getByLabel(/^Kalem 1 miktar/)).toBeVisible(); };
const musteriler = async (page: Page) => (await (await page.request.get(`${ADRES}/api/musteri-tedarikci/firmalar/secim`)).json() as { firmalar: { id: number; ad: string; tur: string }[] }).firmalar.filter((f) => f.tur !== 'tedarikci');
const yaz = async <T,>(page: Page, yol: string, data: unknown): Promise<T> => {
  const c = await page.request.post(`${ADRES}/api/siparisler/teklifler${yol}`, { headers: { 'istek-kimligi': randomUUID() }, data });
  expect(c.status(), await c.text()).toBe(200);
  return await c.json() as T;
};
const verilmisTeklif = async (page: Page, firmaId: number) => {
  const t = await yaz<{ id: number; surum: number; satirlar: { id: number }[] }>(page, '/ekle', { firmaId, baslik: 'ORN teklif', satirlar: [1, 2].map((n) => ({ malzemeNo: null, tanim: `ORN kalem ${String(n)}`, miktar: '40' })) });
  await yaz(page, `/${String(t.id)}/surum-ver`, { surum: t.surum, fiyatlar: t.satirlar.map((s) => ({ satirId: s.id, birimFiyat: '1250' })), iskontoOrani: '5', kdvOrani: '20', teslimGun: 14 });
  return t.id;
};

// Telefonda alt çubuğun notu uzasa da üç satırı geçmez.
async function notUcSatir(page: Page): Promise<void> {
  const not = page.locator('.tc-ozf-sonuc > span');
  await not.evaluate((e) => { e.textContent = 'Örnek uzun not. '.repeat(20); });
  await expect(not).toBeVisible();
  expect(await not.evaluate((e) => Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight)))).toBeLessThanOrEqual(3);
}

test.describe('5502 teklif formu', () => {
  test.use({ hesap: 'ornek.yonetici' });

  // Eski formun aynı boydaki yüksekliği (px): bugünkünden uzayan form geçmez.
  const ESKI: Record<number, readonly [bos: number, besKalem: number, duzenleme: number]> = { 1280: [958, 1309, 885], 768: [1355, 2557, 1451], 360: [2143, 3888, 2408] };
  test('form eskisinden uzun değildir; düğme her kalemde ekrandadır, yana taşma yoktur', async ({ page, ac }) => {
    const [firma] = await musteriler(page);
    test.skip(firma === undefined, 'örnek veride müşteri firması yok');
    await boyla(page);
    const [bos, bes, duzenleme] = ESKI[page.viewportSize()!.width]!;
    await yeniForm(page, ac);
    expect(await formBoyu(page)).toBeLessThanOrEqual(bos);
    for (let i = 0; i < 4; i += 1) await page.getByRole('button', { name: 'Kalem ekle' }).click();
    expect(await formBoyu(page)).toBeLessThanOrEqual(bes);
    for (const n of [1, 3, 5]) {
      await page.getByLabel(new RegExp(`^Kalem ${String(n)} miktar`)).focus();
      await expect(kaydet(page)).toBeInViewport({ ratio: 1 });
    }
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await ac(`/siparisler/teklifler/${String(await verilmisTeklif(page, firma!.id))}/duzenle`);
    await expect(page.getByLabel(/^Kalem 1 miktar/)).toBeVisible();
    expect(await formBoyu(page)).toBeLessThanOrEqual(duzenleme);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  });

  test('eksik formda kaydet ilk eksik kutuya gider, istek yollamaz', async ({ page, ag, ac }) => {
    await yeniForm(page, ac);
    await expect(kaydet(page)).toHaveText('Teklifi kaydet (3 eksik)');
    ag.sifirla();
    await kaydet(page).click();
    await expect(page.getByRole('combobox', { name: /^Müşteri/ })).toBeFocused();
    await expect(page.getByText('Firma seçin.')).toBeVisible();
    expect(ag.yazmalar).toEqual([]);
  });

  test('klavyeyle: Ctrl+Enter teklifi bir kez açar ve ilk sürümü verir', async ({ page, ac }) => {
    const [firma] = await musteriler(page);
    test.skip(firma === undefined, 'örnek veride müşteri firması yok');
    await yeniForm(page, ac);
    await page.getByRole('combobox', { name: /^Müşteri/ }).fill(firma!.ad);
    await page.getByRole('option', { name: firma!.ad }).first().click();
    await page.getByLabel(/^Konu/).fill('ORN braket');
    await page.getByLabel(/^Kalem 1 tanım/).fill('ORN kalem');
    await page.getByLabel(/^Kalem 1 miktar/).fill('40');
    await page.getByLabel(/^Kalem 1 birim fiyat/).fill('1250');
    await expect(kaydet(page)).toHaveText('Teklifi kaydet');
    const yollar: string[] = [];
    page.on('request', (r) => { if (r.method() === 'POST' && r.url().includes('/siparisler/teklifler/')) yollar.push(r.url().replace(/^.*\/teklifler\/(\d+\/)?/, '')); });
    await page.keyboard.press('Control+Enter');
    await expect(page).toHaveURL(/\/siparisler\/teklifler\/\d+/);
    expect(yollar.filter((y) => y === 'ekle' || y === 'surum-ver')).toEqual(['ekle', 'surum-ver']);
  });

  test('telefonda ve %130 yazıda taşmaz; klavye açıkken yazılan kutu ve düğme görünür', async ({ page, ac }) => {
    test.skip(page.viewportSize()!.width !== 360, 'telefon boyları');
    await yazi130(page);
    await boyla(page);
    await yeniForm(page, ac);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await notUcSatir(page);
    await page.setViewportSize({ width: 360, height: 414 });
    for (const ad of [/^Konu/, /^Kalem 1 miktar/, /^Teslim süresi/]) {
      await page.getByLabel(ad).focus();
      await expect(page.getByLabel(ad)).toBeInViewport({ ratio: 1 });
      await expect(kaydet(page)).toBeInViewport({ ratio: 1 });
    }
  });

  test('var olan teklife sürüm: fiyat satırı geniş ekranda tek sıradır; fiyatsızken düğme kapalı ve nedeni yazar; taşmaz', async ({ page, ac }) => {
    const [firma] = await musteriler(page);
    test.skip(firma === undefined, 'örnek veride müşteri firması yok');
    const t = await yaz<{ id: number }>(page, '/ekle', { firmaId: firma!.id, baslik: 'ORN teklif', satirlar: [1, 2].map((n) => ({ malzemeNo: null, tanim: `ORN kalem ${String(n)}`, miktar: '40' })) });
    await ac(`/siparisler/teklifler/${String(t.id)}/teklif-ver`);
    const form = page.locator('form.tc-ozf');
    const ver = form.getByRole('button', { name: 'Teklifi ver' });
    await expect(ver).toBeDisabled();
    await expect(form.getByText(/^2 kalemin birim fiyatı yok/)).toBeVisible();
    for (const n of [1, 2]) await form.getByLabel(new RegExp(`^ORN kalem ${String(n)} birim fiyat`)).fill('10');
    await expect(ver).toBeEnabled();
    await expect(ver).toBeInViewport({ ratio: 1 });
    const satir = await form.getByRole('listitem', { name: 'Kalem 1' }).evaluate((e) => ({ ad: e.children[0]!.getBoundingClientRect().bottom, kutu: e.children[1]!.getBoundingClientRect().top }));
    expect(satir.kutu < satir.ad).toBe(page.viewportSize()!.width > 360);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    if (page.viewportSize()!.width === 360) await notUcSatir(page);
  });

  test('5652: fiyat yazılırken başkası sürüm verirse yazılan fiyat durur, dokunulmayan yeni sürümden gelir, ne olduğu yazar; ikinci basışta verilir', async ({ page, ac }) => {
    const [firma] = await musteriler(page);
    test.skip(firma === undefined, 'örnek veride müşteri firması yok');
    const t = await yaz<{ id: number; surum: number; satirlar: { id: number }[] }>(page, '/ekle', { firmaId: firma!.id, baslik: 'ORN teklif', satirlar: [1, 2].map((n) => ({ malzemeNo: null, tanim: `ORN kalem ${String(n)}`, miktar: '40' })) });
    await ac(`/siparisler/teklifler/${String(t.id)}/teklif-ver`);
    const form = page.locator('form.tc-ozf'), fiyat = (n: number) => form.getByLabel(new RegExp(`^ORN kalem ${String(n)} birim fiyat`)), ver = form.locator('button[type=submit]');
    await fiyat(1).fill('17');
    await fiyat(2).fill('31');
    await yaz(page, `/${String(t.id)}/surum-ver`, { surum: t.surum, fiyatlar: t.satirlar.map((s) => ({ satirId: s.id, birimFiyat: '25' })), iskontoOrani: '5', kdvOrani: '20', teslimGun: 14 });
    await ver.click();
    const not = form.getByText(/^Siz yazarken bu teklife sürüm 1 verildi/);
    await expect(not).toBeInViewport({ ratio: 1 });
    await expect(fiyat(1)).toHaveValue('17');
    await expect(fiyat(2)).toHaveValue('31');
    await expect(form.getByLabel(/^İskonto/)).toHaveValue('5');
    await expect(ver).toHaveText(/^Sürüm 2 olarak ver/);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await ver.click();
    await expect(page.locator('strong').getByText(/^Sürüm 2 (verildi|onay bekliyor)/)).toBeVisible();
    const son = await (await page.request.get(`${ADRES}/api/siparisler/teklifler/${String(t.id)}`)).json() as { sonSurumNo: number };
    expect(son.sonSurumNo).toBe(2);
  });
});
