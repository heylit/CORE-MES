import { expect, test, yazi130 } from './ortak.ts';
import type { Page } from '@playwright/test';

// 5454: depo bütün raflarla açılır. Birim testinin göremediği yerleşim: hiçbir göz sayfadan taşmaz, fare kartı baktığı rafı
// örtmez, dokununca açılan kart dokunulan gözün altında kalmaz, ayrıntıdan dönünce raf ekranda bırakıldığı yerdedir.
test.use({ hesap: 'ornek.yonetici' });

// Örnek veride üç raf vardır; uzun liste için raflar cevapta çoğaltılır. Biri telefona tek satırda sığmayan geniş, biri uzun kodlu raftır.
const RAF_SAYISI = 40;
async function cokRaf(page: Page): Promise<void> {
  await page.route('**/api/atolye/fabrika', async (r) => {
    const yanit = await r.fetch();
    const govde = await yanit.json() as { bolumler: { raflar: Record<string, unknown>[] }[] };
    const bolum = govde.bolumler.find((b) => b.raflar.length > 0)!;
    const ornek = bolum.raflar[0]!;
    bolum.raflar = Array.from({ length: RAF_SAYISI }, (_, i) => (i === 0 ? { ...ornek, bolmeSayisi: 12, katSayisi: 5, gozSayisi: 3 } : { ...ornek, id: 9000 + i, kod: i === 5 ? 'ORNUZUNRAFKODU123456' : `ORN${String(i + 10)}`, ad: `ORN raf ${String(i)}` }));
    await r.fulfill({ response: yanit, json: govde });
  });
  // Her rafın ilk gözünde sekiz malzeme: kart en uzun hâliyle ölçülür.
  await page.route(/\/api\/atolye\/raflar\/\d+\/gozler/, (r) => {
    const raf = Number(/raflar\/(\d+)/.exec(r.request().url())![1]);
    return r.fulfill({ json: { raf: { id: raf, kod: 'ORN', ad: 'ORN', aktif: true }, satirlar: [{ id: raf, adres: 'ORN-01-1-1', bolme: 1, kat: 1, goz: 1 }], toplam: 1, sayfaBoyu: 200 } });
  });
  await page.route('**/api/stok/goz-ozetleri?*', (r) => r.fulfill({ json: { gozler: [{
    gozId: Number(new URL(r.request().url()).searchParams.get('gozIdler')), konumId: 1,
    malzemeler: Array.from({ length: 8 }, (_, i) => ({ malzemeId: i + 1, stokKodu: `ORN-00${String(i)}`, ad: `ORN uzun adlı deneme parçası ${String(i)}`, birim: 'Adet', miktar: '1200.000', ambalaj: null })),
  }] } }));
}
const tasma = (page: Page) => page.locator('main.tc-kabuk-icerik').evaluate((m) => m.scrollWidth - m.clientWidth);
const YOLLAR = ['/stok/depo?bolum=harita', '/atolye/depo'];

for (const yol of YOLLAR) {
  test(`${yol} bütün raflar: sayfa yatay taşmaz, ayrıntıdan dönünce raf aynı yerdedir`, async ({ page, ag, ac }) => {
    await cokRaf(page);
    await ac(yol);
    const raflar = page.locator('.tc-atolye-toplu-raf');
    await expect(raflar).toHaveCount(RAF_SAYISI);
    await expect(raflar.last().locator('rect[data-dolu="true"]')).toHaveCount(1);
    const olcu = page.viewportSize()!;
    for (const g of olcu.width === 360 ? [277, 360] : [olcu.width]) {
      await page.setViewportSize({ width: g, height: olcu.height });
      await expect.poll(() => tasma(page), { message: `${String(g)} px'te ana içerik yatay taşıyor` }).toBeLessThanOrEqual(0);
      // Geniş rafın bölmeleri alt satıra iner: raf kendi içinde de kaymaz.
      expect(await raflar.evaluateAll((l) => l.filter((r) => r.scrollWidth > r.clientWidth + 1).length), `${String(g)} px'te gözleri kesilen raf`).toBe(0);
      const boylar = await raflar.locator('rect[data-hucre="1-1-1"]').evaluateAll((l) => l.map((e) => { const k = e.getBoundingClientRect(); return [k.width, k.height]; }));
      for (const b of [0, 1]) expect(Math.max(...boylar.map((k) => k[b]!)) - Math.min(...boylar.map((k) => k[b]!)), `${String(g)} px'te göz boyu raftan rafa değişiyor`).toBeLessThan(0.1);
    }
    const dugme = raflar.nth(33).getByRole('button');
    await dugme.scrollIntoViewIfNeeded();
    const once = (await dugme.boundingBox())!.y;
    await dugme.focus();
    await page.keyboard.press('Enter');
    const geri = page.getByRole('button', { name: 'Bütün raflar' });
    await expect(geri).toBeInViewport();
    await geri.click();
    await expect(dugme).toBeFocused();
    expect(Math.abs((await dugme.boundingBox())!.y - once), 'raf ekranda yer değiştirdi').toBeLessThanOrEqual(2);
    await page.keyboard.press('Enter');
    await expect(geri).toBeVisible();
    await page.goBack();
    await expect(raflar).toHaveCount(RAF_SAYISI);
    expect(ag.hatalar).toEqual([]);
  });
}

test('fareyle gözün üstüne gelince içi açılır, kart o rafı örtmez; tıklayınca göz ayrıntıda açık gelir', async ({ page, ac }) => {
  test.skip(page.viewportSize()!.width < 1280, 'fare ölçüsü');
  await cokRaf(page);
  await ac(YOLLAR[0]!);
  const raf = page.locator('.tc-atolye-toplu-raf').nth(8), goz = raf.locator('rect[data-hucre="1-1-1"]'), kart = page.locator('.tc-atolye-ic');
  await goz.hover();
  await expect(kart.getByText('+2 malzeme daha')).toBeVisible();
  const [r, k] = [(await raf.boundingBox())!, (await kart.boundingBox())!];
  expect(k.x >= r.x + r.width || k.x + k.width <= r.x || k.y >= r.y + r.height || k.y + k.height <= r.y, 'kart baktığı rafı örtüyor').toBe(true);
  await page.mouse.move(5, 5);
  await expect(kart).toHaveCount(0);
  await goz.click();
  await expect(page.locator('.tc-atolye-goz-paneli')).toBeVisible();
});

test('%130 yazıda fare kartı ekrandan taşmaz, sığmayan malzemeyi sayar; Tab ile gezilen rafın kartı sayfa kayınca kapanmaz', async ({ page, ac }) => {
  test.skip(page.viewportSize()!.width < 1280, 'fare ölçüsü');
  await yazi130(page);
  await cokRaf(page);
  await ac(YOLLAR[0]!);
  const raflar = page.locator('.tc-atolye-toplu-raf'), kart = page.locator('.tc-atolye-ic');
  await raflar.nth(8).locator('rect[data-hucre="1-1-1"]').hover();
  await expect(kart.getByText(/^\+\d malzeme daha$/)).toBeVisible();
  const k = (await kart.boundingBox())!;
  expect(k.y).toBeGreaterThanOrEqual(0);
  expect(k.y + k.height, 'kart ekranın altından taşıyor').toBeLessThanOrEqual(page.viewportSize()!.height);
  await page.mouse.move(5, 5);
  await raflar.first().getByRole('button').focus();
  for (let i = 1; i < RAF_SAYISI; i += 1) {
    await page.keyboard.press('Tab');
    await expect(kart.locator('header b'), `${String(i + 1)}. rafın kartı`).toHaveText(await raflar.nth(i).locator('b').innerText());
  }
});

test.describe('dokunmatik', () => {
  test.use({ hasTouch: true });
  test('ilk dokunuş içini gösterir ve göz görünür kalır, ikinci dokunuş ayrıntıyı açar; göz parmağa yeter', async ({ page, ac }) => {
    test.skip(page.viewportSize()!.width === 1280, 'telefon ve tablet ölçüsü');
    await cokRaf(page);
    await ac(YOLLAR[0]!);
    const raflar = page.locator('.tc-atolye-toplu-raf'), kart = page.locator('.tc-atolye-ic');
    await expect(raflar).toHaveCount(RAF_SAYISI);
    expect(await page.locator('.tc-atolye-toplu-cizim rect').evaluateAll((l) => Math.min(...l.map((e) => e.getBoundingClientRect().width)))).toBeGreaterThanOrEqual(22);
    for (const sira of [20, RAF_SAYISI - 1]) {
      const goz = raflar.nth(sira).locator('rect[data-hucre="1-1-1"]');
      await goz.scrollIntoViewIfNeeded();
      await goz.tap();
      await expect(kart.getByText('+5 malzeme daha')).toBeVisible();
      const [g, k] = [(await goz.boundingBox())!, (await kart.boundingBox())!];
      expect(g.y + g.height, 'dokunulan göz kartın altında').toBeLessThanOrEqual(k.y);
      expect(g.y).toBeGreaterThanOrEqual(0);
      expect(k.height).toBeLessThanOrEqual(page.viewportSize()!.height / 2 + 1);
      if (sira === 20) await kart.getByRole('button', { name: 'Kapat' }).tap(); else await goz.tap();
      await expect(kart).toHaveCount(0);
    }
    await expect(page.locator('.tc-atolye-goz-paneli')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Bütün raflar' })).toBeInViewport();
  });
});
