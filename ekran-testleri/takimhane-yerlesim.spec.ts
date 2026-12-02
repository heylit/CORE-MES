import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Browser, Page } from '@playwright/test';
import { ADRES, expect, tasmaOlc, test } from './ortak.ts';
import { oturumDosyasi } from './yollar.ts';

// 4090 Yerleşim (karar a, seçenek 1): kişide ve tezgâhta duran takımlar alan kartlarında; karttan Teslim al iade penceresini açar.
// Örnek veride takım stoğu ve kabul edilmiş teslim yoktur: test kendi kartını (SF-ORN-00007, kütüphanede Parmak Freze Ø6) bağlar,
// açılış yazar, yöneticiyle ornek.operator1'e bir adet çıkarır, operatör kabul eder. Envanter (00005) ve kütüphane (00001, 00003)
// testlerinin kartları kullanılmaz; ekran testleri paralel koşar.
test.use({ hesap: 'ornek.yonetici' });
const KOD = 'SF-ORN-00007';

type Takim = { kartKimlik: number; kod: string; ad: string; gozler: { adet: number }[] };

async function takim(page: Page): Promise<Takim | undefined> {
  const l = await page.request.get(`${ADRES}/api/takimhane/takimlar`);
  expect(l.status(), await l.text()).toBe(200);
  return (await l.json() as { takimlar: Takim[] }).takimlar.find((t) => t.kod === KOD);
}

async function kisiyeTeslim(page: Page, browser: Browser): Promise<{ kisi: string; ad: string }> {
  const { kisiId } = JSON.parse(readFileSync(oturumDosyasi('ornek.operator1'), 'utf8')) as { kisiId: number };
  const s = await page.request.get(`${ADRES}/api/takimhane/secenekler`);
  expect(s.status(), await s.text()).toBe(200);
  const kisi = (await s.json() as { kisiler: { id: number; ad: string }[] }).kisiler.find((k) => k.id === kisiId)?.ad;
  if (kisi === undefined) throw new Error('ornek.operator1 seçeneklerde yok');
  const c0 = await page.request.get(`${ADRES}/api/cnc-kurulum/takimlar/stok-kartlari?metin=${KOD}`);
  expect(c0.status(), await c0.text()).toBe(200);
  const kart = (await c0.json() as { kartlar: { malzemeId: number; kod: string }[] }).kartlar.find((k) => k.kod === KOD);
  if (kart === undefined) throw new Error(`örnek veride ${KOD} yok`);
  const b = await page.request.post(`${ADRES}/api/cnc-kurulum/takimlar/stok-karti`, { data: { kimlik: 'em6', malzemeId: kart.malzemeId } });
  expect(b.status(), await b.text()).toBe(200);
  let t = await takim(page);
  if (t === undefined) throw new Error(`${KOD} Takımhane'de yok`);
  if (t.gozler.reduce((a, g) => a + g.adet, 0) < 1) {
    const g = await page.request.get(`${ADRES}/api/takimhane/raf-gozleri?kart=${String(t.kartKimlik)}`);
    const goz = (await g.json() as { gozler: { konumKimligi: number; dolu: boolean }[] }).gozler.find((x) => !x.dolu);
    if (goz === undefined) throw new Error('boş raf gözü yok');
    // Üç genişlik aynı anda açılış yazabilir; ikincisi 409 alır, stok yine yazılmıştır.
    const a = await page.request.post(`${ADRES}/api/takimhane/giris`, {
      headers: { 'istek-kimligi': randomUUID() }, data: { kartKimlik: t.kartKimlik, konumKimligi: goz.konumKimligi, adet: 20, istekKimligi: randomUUID() },
    });
    expect([200, 409], await a.text()).toContain(a.status());
    t = await takim(page);
  }
  if (t === undefined) throw new Error(`${KOD} Takımhane'de yok`);
  const c = await page.request.post(`${ADRES}/api/takimhane/cikis`, {
    headers: { 'istek-kimligi': randomUUID() },
    data: { kartKimlik: t.kartKimlik, adet: 1, kisiId, istasyonId: null, uretimEmriId: null, istekKimligi: randomUUID() },
  });
  expect(c.status(), await c.text()).toBe(200);
  const tes = (await c.json() as { teslim: { id: number; surum: number } }).teslim;
  const operator = await browser.newContext({ storageState: oturumDosyasi('ornek.operator1') });
  const a = await operator.request.post(`${ADRES}/api/stok/teslimler/${String(tes.id)}/teslim-al`, { headers: { 'istek-kimligi': randomUUID() }, data: { surum: tes.surum, alinan: '1' } });
  expect(a.status(), await a.text()).toBe(200);
  await operator.close();
  return { kisi, ad: t.ad };
}

test('yerleşimde kişideki takım kartında görünür; süzgeç ve Teslim al çalışır, taşmaz', async ({ page, ac, ag, browser }) => {
  test.setTimeout(90_000);
  const genislik = page.viewportSize()?.width ?? 0;
  const klasor = process.env['TMIV2_EKRAN_GORUNTU_KLASORU'];
  const resim = async (ad: string): Promise<void> => { if (klasor) await page.screenshot({ path: `${klasor}/${ad}-${String(genislik)}.png`, fullPage: true }); };
  const { kisi, ad } = await kisiyeTeslim(page, browser);
  await ac('/takimhane/yerlesim');
  await expect(page.getByRole('main').getByRole('heading', { name: 'Yerleşim' })).toBeVisible();
  const liste = page.getByRole('list', { name: `${kisi} üzerindekiler` });
  await expect(liste.getByText(ad).first()).toBeVisible();
  await expect(liste.getByText(/az önce|dakikadır|saattir|gündür/).first()).toBeVisible();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  // Satır kartın içinde kalır (rozet, süre ve düğme yer yoksa alt satıra iner); telefonda ve tablette düğme dokunma boyunda.
  const tasan = (): Promise<number> => liste.evaluate((ul) => [...ul.querySelectorAll('li > *')]
    .filter((x) => x.scrollWidth > x.clientWidth + 1 || x.getBoundingClientRect().right > ul.getBoundingClientRect().right + 1).length);
  expect(await tasan()).toBe(0);
  if (genislik < 768) {
    // Telefonda %130 yazı: satır yine kartın içinde kalır.
    await page.evaluate(() => { document.documentElement.style.fontSize = '130%'; });
    expect(await tasan()).toBe(0);
    await page.evaluate(() => { document.documentElement.style.fontSize = ''; });
  }
  const dugme = liste.getByRole('button', { name: `${ad} teslim al` }).first();
  if (genislik < 1280) expect((await dugme.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  await resim('22-yerlesim');

  // Süzgeç: Tezgâhta seçilince kişi kartı gizlenir, Kişide seçilince geri gelir.
  const goster = page.getByRole('tablist', { name: 'Göster' });
  await goster.getByRole('tab', { name: /Tezgâhta/ }).click();
  await expect(liste).toBeHidden();
  await goster.getByRole('tab', { name: /Kişide/ }).click();
  await expect(liste).toBeVisible();

  // Arama kişi adıyla kartı bulur.
  const ara = page.getByRole('main').getByRole('textbox', { name: 'Ara' });
  await ara.fill('ORN-yok-boyle-alan');
  await expect(liste).toBeHidden();
  await ara.fill(kisi);
  await expect(liste).toBeVisible();

  // Teslim al iade penceresini açar; pencere kapanınca yazma yoktur.
  await liste.getByRole('button', { name: `${ad} teslim al` }).first().click();
  const pencere = page.getByRole('dialog');
  await expect(pencere).toBeVisible();
  await resim('23-yerlesim-teslim-al');
  await page.keyboard.press('Escape');
  await expect(pencere).toBeHidden();
  expect(ag.yazmalar).toEqual([]);
  expect(ag.hatalar).toEqual([]);
});

// Takımhane sayfası yetkisi olmayan operatör (takımı elinde tutan) Yerleşim'i ve Teslim al düğmesini görmez; teslimdekiler okunmaz.
test.describe('yetkisiz', () => {
  test.use({ hesap: 'ornek.operator1' });
  test('operatör Yerleşim sayfasını ve Teslim al düğmesini görmez', async ({ page, ac }) => {
    await ac('/takimhane/yerlesim');
    await expect(page.getByText('Bu bölümü görme yetkiniz yok.')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Yerleşim' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /teslim al/i })).toHaveCount(0);
    const r = await page.request.get(`${ADRES}/api/takimhane/teslimdekiler`);
    expect(r.status()).toBe(403);
  });
});
