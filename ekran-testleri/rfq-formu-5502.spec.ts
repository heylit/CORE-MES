import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { ADRES, expect, tasmaOlc, test, yazi130 } from './ortak.ts';

// 5502: yeni satış RFQ ortak özetli formda, listenin sayfasında. Yazılanlar ORN-.
const kaydet = (page: Page) => page.locator('.tc-ozf button[type=submit]');
const boyla = async (page: Page) => { const w = page.viewportSize()!.width; await page.setViewportSize(w === 1280 ? { width: 1280, height: 800 } : w === 768 ? { width: 768, height: 1024 } : { width: 360, height: 740 }); };
const formBoyu = (page: Page) => page.locator('.tc-ozf').evaluate((e) => Math.round(e.getBoundingClientRect().height));
const yeniForm = async (page: Page, ac: (yol: string) => Promise<unknown>) => { await ac('/siparisler/rfq?yeni=1'); await expect(page.getByLabel(/^Kalem 1 miktar/)).toBeVisible(); };

test.describe('5502 yeni satış RFQ', () => {
  test.use({ hesap: 'ornek.yonetici' });

  // Eski formun aynı boydaki yüksekliği (px): bugünkünden uzayan form geçmez.
  const ESKI: Record<number, readonly [bos: number, besKalem: number]> = { 1280: [739, 951], 768: [964, 1854], 360: [1282, 2446] };
  test('form eskisinden uzun değildir; düğme her kalemde ekrandadır, yana taşma yoktur', async ({ page, ac }) => {
    await boyla(page);
    const [bos, bes] = ESKI[page.viewportSize()!.width]!;
    await yeniForm(page, ac);
    expect(await formBoyu(page)).toBeLessThanOrEqual(bos);
    for (let i = 0; i < 4; i += 1) await page.getByRole('button', { name: 'Kalem ekle' }).click();
    expect(await formBoyu(page)).toBeLessThanOrEqual(bes);
    for (const n of [1, 3, 5]) {
      await page.getByLabel(new RegExp(`^Kalem ${String(n)} miktar`)).focus();
      await expect(kaydet(page)).toBeInViewport({ ratio: 1 });
    }
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  });

  test('eksik formda kaydet ilk eksik kutuya gider, istek yollamaz', async ({ page, ag, ac }) => {
    await yeniForm(page, ac);
    await expect(kaydet(page)).toHaveText("RFQ'yu aç (4 eksik)");
    ag.sifirla();
    await kaydet(page).click();
    await expect(page.getByRole('combobox', { name: /^Müşteri/ })).toBeFocused();
    await expect(page.getByText('Müşteri seçin.')).toBeVisible();
    expect(ag.yazmalar).toEqual([]);
  });

  test('klavyeyle: miktarda Enter yeni kaleme geçer, Ctrl+Enter bir kez kaydeder ve kayda gider', async ({ page, ac }) => {
    const firma = (await (await page.request.get(`${ADRES}/api/musteri-tedarikci/firmalar/secim`)).json() as { firmalar: { ad: string; tur: string }[] }).firmalar.find((f) => f.tur !== 'tedarikci');
    test.skip(firma === undefined, 'örnek veride müşteri firması yok');
    await yeniForm(page, ac);
    const musteri = page.getByRole('combobox', { name: /^Müşteri/ });
    await musteri.fill(firma!.ad);
    await page.getByRole('option', { name: firma!.ad }).first().click();
    await page.getByLabel(/^Müşteri RFQ no/).fill(`ORN-MRFQ-${randomUUID().slice(0, 8)}`);
    await page.getByLabel(/^Konu/).fill('Örnek braket');
    await page.getByLabel(/^Kalem 1 tanım/).fill('Örnek kalem');
    await page.getByLabel(/^Kalem 1 miktar/).fill('40');
    await page.keyboard.press('Enter');
    await expect(page.getByLabel(/^Kalem 2 malzeme kodu/)).toBeFocused();
    await expect(kaydet(page)).toHaveText("RFQ'yu aç (1 eksik)");
    await page.getByRole('button', { name: 'Kalem 2 sil' }).click();
    await page.getByLabel(/^Kalem 1 miktar/).focus();
    const istekler: string[] = [];
    page.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith('/rfq/ekle')) istekler.push(r.url()); });
    await page.keyboard.press('Control+Enter');
    await expect(page).toHaveURL(/\/siparisler\/rfq\/\d+$/);
    expect(istekler).toHaveLength(1);
  });

  test('telefonda ve %130 yazıda taşmaz; klavye açıkken yazılan kutu ve düğme görünür', async ({ page, ac }) => {
    test.skip(page.viewportSize()!.width !== 360, 'telefon boyları');
    await yazi130(page);
    await boyla(page);
    await yeniForm(page, ac);
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    await page.setViewportSize({ width: 360, height: 414 });
    for (const ad of [/^Konu/, /^Kalem 1 miktar/]) {
      await page.getByLabel(ad).focus();
      await expect(page.getByLabel(ad)).toBeInViewport({ ratio: 1 });
      await expect(kaydet(page)).toBeInViewport({ ratio: 1 });
    }
  });
});
