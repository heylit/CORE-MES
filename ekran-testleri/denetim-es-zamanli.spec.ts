import { readFileSync } from 'node:fs';
import type { Browser, Locator, Page } from '@playwright/test';
import { ADRES, expect, tasmaOlc, test } from './ortak.ts';
import { oturumDosyasi } from './yollar.ts';

// 4902: iki kişi gerçek sunucuda aynı denetim kaydına aynı anda yazar. Yoklama 10 saniyede birdir; ikinci kişi ilkinin yazdığını
// görmeden yazar. Üç genişlik aynı anda koşar ve aynı kaydı kullanır: her genişlik kendi sorularına yazar.
test.use({ hesap: 'ornek.yonetici' });

const SORULAR: Record<string, readonly [number, number]> = { g360: [1, 2], g768: [3, 4], g1280: [5, 6] };

async function ikinciKisi(browser: Browser, page: Page): Promise<Page> {
  const dosya = oturumDosyasi('ornek.kalite');
  const { kisiId } = JSON.parse(readFileSync(dosya, 'utf8')) as { kisiId: number };
  const baglam = await browser.newContext({ storageState: dosya, viewport: page.viewportSize(), locale: 'tr-TR', timezoneId: 'Europe/Istanbul' });
  await baglam.addInitScript((id: number) => {
    localStorage.setItem(`tmi:tanitim:${String(id)}`, '1');
    const gun = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(Date.now());
    localStorage.setItem('tmi.karsilama', `${String(id)}|${gun}`);
  }, kisiId);
  return baglam.newPage();
}

const simulasyonAc = async (p: Page): Promise<void> => {
  await p.goto(`${ADRES}/denetim-hazirlik/yeni/simulasyon`, { waitUntil: 'domcontentloaded' });
  await expect(p.getByRole('group', { name: 'Puan' })).toBeVisible();
};
const soruyaGit = (p: Page, n: number) => p.getByRole('button', { name: new RegExp(`^Soru ${String(n)}, `) }).click();
const puan = (p: Page, sira: number): Locator => p.getByRole('group', { name: 'Puan' }).getByRole('button').nth(sira);
const secili = async (p: Page): Promise<number> => {
  const d = await p.getByRole('group', { name: 'Puan' }).getByRole('button').evaluateAll((l) => l.findIndex((x) => x.getAttribute('aria-pressed') === 'true'));
  return d;
};
const yazildi = (p: Page, durum: number) => p.waitForResponse((c) => c.url().endsWith('/denetim-hazirlik/belge/yaz') && c.status() === durum);
const kaydedildi = async (p: Page, eylem: () => Promise<void>): Promise<void> => {
  const cevap = yazildi(p, 200);
  await eylem();
  await cevap;
};

test('C1, C3 iki kişi yazar: farklı soruların ikisi de kalır; aynı soruda iki değer görünür ve seçilir', async ({ page, browser }, bilgi) => {
  const [ortak, digeri] = SORULAR[bilgi.project.name] ?? [7, 8];
  const b = await ikinciKisi(browser, page);
  await simulasyonAc(page);
  await soruyaGit(page, ortak);
  await simulasyonAc(b);
  await soruyaGit(b, ortak);
  const onceki = await secili(page);
  const [onun, benim] = [0, 1, 2, 3].filter((x) => x !== onceki) as [number, number];

  await kaydedildi(page, () => puan(page, onun).click());
  await kaydedildi(b, async () => {
    await puan(b, benim).click();
    await soruyaGit(b, digeri);
    await puan(b, (await secili(b)) === 2 ? 3 : 2).click();
  });

  const satirlar = b.getByRole('region', { name: 'Yazılamayan cevaplar' });
  await b.getByRole('button', { name: 'Göster', exact: true }).click();
  await expect(satirlar.getByRole('button', { name: 'Benimkini yaz' })).toBeInViewport();
  await expect(b.getByText('1 cevabınız yazılmadı', { exact: true })).toBeVisible();
  expect((await tasmaOlc(b)).belge).toBeLessThanOrEqual(0);
  const digerPuan = await secili(b);
  await soruyaGit(b, ortak);
  await expect(puan(b, onun)).toHaveAttribute('aria-pressed', 'true');

  await kaydedildi(b, () => satirlar.getByRole('button', { name: 'Benimkini yaz' }).click());
  await expect(satirlar).toHaveCount(0);
  await expect(puan(b, benim)).toHaveAttribute('aria-pressed', 'true');

  // Kayıt sunucudan yeniden okunur: iki kişinin cevabı da oradadır.
  await simulasyonAc(page);
  await soruyaGit(page, ortak);
  await expect(puan(page, benim)).toHaveAttribute('aria-pressed', 'true');
  await soruyaGit(page, digeri);
  await expect(puan(page, digerPuan)).toHaveAttribute('aria-pressed', 'true');
  await b.context().close();
});

test('T3 iki kişi aynı denetimin sonucuna birer bulgu yazar: ikisi de kayıtta kalır', async ({ page, browser }, bilgi) => {
  const im = `${bilgi.project.name}-${String(Date.now())}`;
  const takvim = `${ADRES}/denetim-hazirlik/yeni/takvim`;
  await page.goto(takvim, { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Yeni denetim' }).click();
  const yeni = page.getByRole('form', { name: 'Yeni denetim' });
  // Geçmiş tarihli denetim kaydedilince sonuç formu kendiliğinden açılır.
  await yeni.getByLabel('Başlangıç tarihi').fill('2026-01-15');
  await yeni.getByLabel('Belgelendirme kuruluşu').fill(`ORN ${im}`);
  await kaydedildi(page, () => yeni.getByRole('button', { name: 'Kaydet' }).click());

  const b = await ikinciKisi(browser, page);
  await b.goto(takvim, { waitUntil: 'domcontentloaded' });
  const satir = b.locator('li, tr, article, div').filter({ hasText: `ORN ${im}` }).filter({ has: b.getByRole('button', { name: 'Sonucu gir' }) }).last();
  await satir.getByRole('button', { name: 'Sonucu gir' }).click();
  const formlar = [page, b].map((p) => p.getByRole('form', { name: 'Denetim sonucu' })) as [Locator, Locator];
  for (const [i, f] of formlar.entries()) {
    await f.getByRole('button', { name: 'Bulgu ekle' }).click();
    await f.getByLabel('Bulgunun kısa tanımı').fill(`ORN bulgu ${im}-${String(i)}`);
  }
  await kaydedildi(page, () => formlar[0].getByRole('button', { name: 'Kaydet' }).click());
  await kaydedildi(b, () => formlar[1].getByRole('button', { name: 'Kaydet' }).click());
  const kayit = await (await page.request.get(`${ADRES}/api/denetim-hazirlik/belge?yol=${encodeURIComponent('yerel/kalite-denetim-v4')}`)).text();
  for (const i of [0, 1]) expect(kayit).toContain(`ORN bulgu ${im}-${String(i)}`);
  await b.context().close();
});
