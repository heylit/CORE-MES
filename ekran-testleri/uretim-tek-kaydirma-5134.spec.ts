import type { Page } from '@playwright/test';
import { expect, test } from './ortak.ts';

// 5134: Adım Durumu matrisi ve Hazırlık şablonu tablosu kendi içinde dikey kaymaz, yalnız sayfa kayar. Başlık, seçim şeridi, adım ayrıntısı
// ve kayıt çubuğu görünür kalır, birbirini örtmez. Örnek veri az olduğundan cevaptaki satırlar çoğaltılır.
test.use({ hesap: 'ornek.yonetici' });

// Biten testte yarım kalan sahte cevap hata sayılmaz.
test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); });

const MATRIS = 'Adım matrisi';
const SABLON = 'Hazırlık şablonu tablosu';

async function uzunMatris(page: Page): Promise<void> {
  let gercekId = 0;
  // Çoğaltılan emrin ayrıntısı sunucuda yoktur; ilk gerçek emrinki verilir.
  await page.route(/\/api\/adimli-emirler\/900\d{3}\/adim-durumu/, async (r) => {
    await r.fulfill({ response: await r.fetch({ url: r.request().url().replace(/900\d{3}/, String(gercekId)) }) });
  });
  await page.route('**/api/adimli-emirler/adim-matrisi*', async (r) => {
    const c = await r.fetch();
    const g = await c.json() as { emirler: { emirId: number; emirNo: string }[] };
    const ornek = g.emirler;
    gercekId = ornek[0]!.emirId;
    g.emirler = Array.from({ length: 40 }, (_, i) => {
      const e = ornek[i % ornek.length]!;
      return i < ornek.length ? e : { ...e, emirId: 900_000 + i, emirNo: `ORN-${String(i)}` };
    });
    await r.fulfill({ response: c, json: g });
  });
}

const olc = (page: Page, bolge: string) => page.locator('main.tc-kabuk-icerik').evaluate((m, ad) => {
  const kap = m.querySelector<HTMLElement>(`[role="region"][aria-label="${ad}"]`)!;
  const alan = m.getBoundingClientRect();
  const kutu = (s: string) => {
    const e = m.querySelector(s);
    if (e === null || !e.checkVisibility()) return null;
    const k = e.getBoundingClientRect();
    return { ust: Math.round(k.top - alan.top), alt: Math.round(alan.bottom - k.bottom), boy: Math.round(k.height) };
  };
  return {
    icKayan: [...m.querySelectorAll('*')].filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1 && e.checkVisibility()).map((e) => e.className),
    kapTasma: getComputedStyle(kap).overflowY, sayfa: Math.round(m.scrollTop), alan: Math.round(alan.height),
    baslik: Math.round(kap.querySelector('thead th')!.getBoundingClientRect().top - alan.top),
    serit: kutu('.tc-am-seritlar'), panel: kutu('.tc-am-panel'), cubuk: kutu('.tc-hs-cubuk'),
  };
}, bolge);

async function sayfayiKaydir(page: Page, px: number): Promise<void> {
  const { width, height } = page.viewportSize()!;
  await page.mouse.move(width / 2, height / 2);
  await page.mouse.wheel(0, px);
}

test('uzun adım matrisinde yalnız sayfa kayar; başlık ve seçim şeridi görünür kalır', async ({ page, ag, ac }) => {
  await uzunMatris(page);
  await ac('/uretim-emirleri?gorunum=adim-durumu');
  const matris = page.getByRole('region', { name: MATRIS });
  await expect(matris.locator('tbody tr')).toHaveCount(40);
  const en = page.viewportSize()!.width;
  await page.getByRole('button', { name: 'Çoklu seç' }).click();
  await matris.locator('[data-am-k]').nth(0).click();
  await matris.locator('[data-am-k]').nth(1).click();
  await sayfayiKaydir(page, 1500);
  await expect.poll(async () => (await olc(page, MATRIS)).sayfa, 'tekerlek matrisin üstünde sayfayı kaydırır').toBeGreaterThan(1000);
  const o = await olc(page, MATRIS);
  expect(o.kapTasma).toBe('clip');
  expect(o.icKayan, 'sayfanın içinde ikinci dikey kaydırma').toEqual([]);
  expect(o.serit).not.toBeNull();
  if (en >= 768) {
    expect(o.serit!.ust, 'şerit üstte yapışmadı').toBe(0);
    expect(Math.abs(o.baslik - o.serit!.boy), 'başlık şeridin hemen altında değil').toBeLessThanOrEqual(1);
  } else {
    expect(o.baslik, 'başlık üstte yapışmadı').toBe(0);
    expect(o.serit!.alt, 'şerit altta görünür kalmadı').toBeGreaterThanOrEqual(0);
  }
  expect(ag.hatalar).toEqual([]);
});

test('uzun matriste adım ayrıntısı altta görünür; seçili hücre başlığın ve panelin altında kalmaz', async ({ page, ag, ac }) => {
  await uzunMatris(page);
  await ac('/uretim-emirleri?gorunum=adim-durumu');
  const matris = page.getByRole('region', { name: MATRIS });
  await expect(matris.locator('tbody tr')).toHaveCount(40);
  const hucre = matris.locator('tbody tr').nth(20).locator('[data-am-k]').first();
  await hucre.click();
  const panel = page.getByRole('complementary', { name: 'Adım ayrıntısı' });
  await expect(panel).toBeInViewport();
  if (page.viewportSize()!.width >= 768) {
    await expect.poll(async () => {
      const h = (await hucre.boundingBox())!;
      const p = (await panel.boundingBox())!;
      const b = (await matris.locator('thead th').first().boundingBox())!;
      return h.y >= b.y + b.height - 1 && h.y + h.height <= p.y + 1;
    }).toBe(true);
    expect((await olc(page, MATRIS)).panel!.alt, 'panel alta yapışmadı').toBe(0);
  }
  expect(ag.hatalar).toEqual([]);
});

test('hazırlık şablonunda yalnız sayfa kayar; başlık ve kayıt çubuğu görünür kalır', async ({ page, ag, ac }) => {
  await ac('/uretim-emirleri/hazirlik-listesi?sekme=sablon');
  const tablo = page.getByRole('region', { name: SABLON });
  await expect(tablo.locator('tbody tr').first()).toBeVisible();
  await tablo.locator('tbody input[type="checkbox"]:enabled').first().click();
  await expect(page.getByRole('region', { name: 'Kaydedilmemiş değişiklikler' })).toBeInViewport();
  await tablo.locator('tbody tr').nth(8).evaluate((e) => { e.scrollIntoView({ block: 'center' }); });
  const o = await olc(page, SABLON);
  expect(o.kapTasma).toBe('clip');
  expect(o.icKayan, 'sayfanın içinde ikinci dikey kaydırma').toEqual([]);
  expect(o.baslik, 'başlık üstte yapışmadı').toBe(0);
  expect(o.cubuk!.alt, 'kayıt çubuğu alta yapışmadı').toBe(0);
  expect(o.cubuk!.boy, 'çubuk ekranın çoğunu örtmez').toBeLessThan(o.alan * 0.45);
  expect(ag.hatalar).toEqual([]);
});
