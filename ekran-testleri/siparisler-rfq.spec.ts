import { randomUUID } from 'node:crypto';
import { ADRES, expect, tasmaOlc, test } from './ortak.ts';

// 3829 dilim 2a: Satış RFQ listesi, yeni RFQ formu ve kaydı 360, 768 ve 1280 genişlikte taşmadan çizilir.
test.use({ hesap: 'ornek.yonetici' });

test('Satış RFQ: liste, yeni form ve kayıt (aşama şeridi, kalemler) taşmadan çizilir', async ({ page, ag, ac }) => {
  const firma = (await (await page.request.get(`${ADRES}/api/musteri-tedarikci/firmalar/secim`)).json() as { firmalar: { id: number; tur: string }[] })
    .firmalar.find((f) => f.tur !== 'tedarikci');
  test.skip(firma === undefined, 'örnek veride müşteri firması yok');
  const konu = `Ekran testi RFQ ${randomUUID().slice(0, 8)}`;
  const c = await page.request.post(`${ADRES}/api/siparisler/rfq/ekle`, {
    headers: { 'istek-kimligi': randomUUID() },
    data: { firmaId: firma?.id, konu, sonTarih: '2099-01-10', kalemler: [{ malzemeNo: null, tanim: 'Ekran testi kalemi', miktar: '40' }] },
  });
  expect(c.status(), await c.text()).toBe(200);
  const r = await c.json() as { id: number; no: string };

  await ac('/siparisler/rfq');
  await expect(page.getByRole('table', { name: 'Satış RFQ' }).or(page.getByRole('list', { name: 'Satış RFQ' }))).toBeVisible();
  await expect(page.getByRole('tablist', { name: 'RFQ durumu' })).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'liste yatay taşma').toBeLessThanOrEqual(0);

  await ac('/siparisler/rfq/yeni');
  const form = page.getByRole('form', { name: 'RFQ' });
  await expect(form.getByLabel(/^Konu/)).toBeVisible();
  await expect(form.getByLabel(/^Kalem 1 tanım/)).toBeVisible();
  await expect(form.getByRole('button', { name: "RFQ'yu aç" })).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'form yatay taşma').toBeLessThanOrEqual(0);
  // Arayüz 2a ORTA 1: boş gönderimde yapışkan çubuk yalnız sayı ve düğme taşır; hata listesi akışta, çubuk ekranın üçte birini geçmez.
  for (let i = 0; i < 7; i += 1) await form.getByRole('button', { name: 'Kalem ekle' }).click();
  await form.getByRole('button', { name: "RFQ'yu aç" }).click();
  await expect(form.getByText(/^\d+ alanda eksik$/)).toBeVisible();
  const cubuk = await form.locator('.tc-sp-kademe-cubuk').evaluate((o) => o.getBoundingClientRect().height);
  expect(cubuk, 'gönder çubuğu yüksekliği').toBeLessThanOrEqual((page.viewportSize()?.height ?? 0) / 3);
  await expect(form.getByRole('button', { name: "RFQ'yu aç" })).toBeInViewport();

  await ac(`/siparisler/rfq/${String(r.id)}`);
  await expect(page.getByRole('heading', { name: new RegExp(r.no) })).toBeVisible();
  const serit = page.getByRole('list', { name: 'RFQ aşamaları' });
  await expect(serit.getByText('GO/NO-GO')).toBeVisible();
  // Arayüz tur 2 c: "GO/NO-GO" tireden kırılmaz (tek satır).
  const yukseklik = await serit.getByText('GO/NO-GO').evaluate((o) => o.getBoundingClientRect().height);
  const satir = await serit.getByText('RFQ', { exact: true }).evaluate((o) => o.getBoundingClientRect().height);
  expect(yukseklik).toBeLessThanOrEqual(satir + 1);
  // Geniş ekranda yükseklik kırılmayı yakalamaz: kırılmama kuralının kendisi ölçülür.
  expect(await serit.getByText('GO/NO-GO').evaluate((o) => getComputedStyle(o).whiteSpace)).toBe('nowrap');
  await expect(page.getByText('Ekran testi kalemi')).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'kayıt yatay taşma').toBeLessThanOrEqual(0);
  expect(ag.hatalar).toEqual([]);
});
