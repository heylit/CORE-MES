import type { Locator, Page } from '@playwright/test';
import type { Ayar, AyarlarCevabi } from '#paylasilan/sozlesme/ayarlar.ts';
import { expect, test, yazi130 } from './ortak.ts';

// 5367: Görünüm ve hareket sekmesinde her etkileşimin satır içi sahnesi. Kayıt cevabı sabittir; kurumun ayarı değişmez.
test.use({ hesap: 'ornek.yonetici' });

const YOL = '/ayarlar?bolum=firma&konu=gorunum';
const dene = (page: Page) => page.getByRole('button', { name: /^Dene: / });
const oynayan = (page: Page) => page.evaluate(() => document.getAnimations().filter((a) => a instanceof CSSAnimation && a.animationName.startsWith('tc-es-') && a.playState === 'running').length);
// Üstüne gelme de sahneyi yeniler: okunan sahne tam o an değişebilir, bu yüzden yoklanır.
const hareketi = (sahne: Locator) => sahne.evaluate((s) => s.getAnimations({ subtree: true }).length);
// Düğmenin yazısı düğmenin, düğme satırın içinde kalır; sayfa taşması ölçüsü bunu görmez.
const tasanlar = (page: Page) => page.evaluate(() => [...document.querySelectorAll('.tc-etki-satir')].flatMap((satir) => {
  const sag = satir.getBoundingClientRect().right;
  return [...satir.querySelectorAll('.tc-dugme, .tc-ackapa')].filter((d) => {
    const k = d.getBoundingClientRect();
    return k.right > sag + 1 || d.scrollWidth > d.clientWidth + 1 || [...d.querySelectorAll('*')].some((c) => c.getBoundingClientRect().right > k.right + 1);
  }).map((d) => `${d.className}: ${d.textContent}`);
}));
async function kayitSahte(page: Page): Promise<void> {
  await page.route(/\/api\/ayarlar\/[^/]+\/degistir$/, async (r) => {
    const liste = await (await page.request.get('/api/ayarlar')).json() as AyarlarCevabi;
    const anahtar = decodeURIComponent(new URL(r.request().url()).pathname.split('/')[3] ?? '');
    const eski = liste.ayarlar.find((a) => a.anahtar === anahtar);
    await r.fulfill({ json: { ...eski, ...r.request().postDataJSON() as object } as Ayar });
  });
}

test.describe('hareket açık', () => {
  test.use({ contextOptions: { reducedMotion: 'no-preference' } });

  test('Dene her sahneyi oynatır, sahne kendiliğinden durur; art arda basış artık bırakmaz', async ({ page, ac }) => {
    await ac(YOL);
    await expect(dene(page)).toHaveCount(18);
    for (const d of await dene(page).all()) {
      await d.click();
      const sahne = d.locator('xpath=ancestor::li[1]').locator('.tc-es');
      await expect.poll(() => hareketi(sahne), { message: await d.getAttribute('aria-label') ?? '' }).toBeGreaterThan(0);
    }
    await dene(page).first().click();
    await dene(page).first().click();
    // Sahne gerçek pencere ya da bildirim açmaz.
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.mouse.move(0, 0);
    await expect.poll(() => oynayan(page)).toBe(0);
  });

  test('hareket dili Kapalı iken ekran durur, Dene yine oynatır', async ({ page, ac }) => {
    await page.route(/\/api\/gorunum$/, async (r) => { const c = await r.fetch(); await r.fulfill({ response: c, json: { ...await c.json() as object, hareket: 'kapali' } }); });
    await ac(YOL);
    await expect(page.locator('html')).toHaveAttribute('data-hareket', 'kapali');
    await page.getByRole('button', { name: 'Dene: Yükleme çizgisi' }).click();
    await expect.poll(() => oynayan(page)).toBeGreaterThan(0);
  });

  test('anahtar kapanınca satır kaymaz, sahne yine oynar', async ({ page, ac }) => {
    await kayitSahte(page);
    await ac(YOL);
    const satir = page.locator('.tc-etki-satir').filter({ has: page.getByRole('switch', { name: 'Düğme dalgası' }) });
    const dugme = satir.getByRole('button', { name: 'Dene: Düğme dalgası' });
    await dugme.scrollIntoViewIfNeeded();
    const once = await dugme.boundingBox();
    await satir.getByRole('switch').click();
    await expect(satir.getByRole('switch')).toHaveAttribute('aria-checked', 'false');
    expect((await dugme.boundingBox())!.x).toBeCloseTo(once!.x, 0);
    expect(await tasanlar(page)).toEqual([]);
    await dugme.click();
    await expect.poll(() => hareketi(satir.locator('.tc-es'))).toBeGreaterThan(0);
  });
});

test('cihazda animasyon kapalıyken neden, basılan düğmeyle aynı ekranda yazar; sahne durur', async ({ page, ac }) => {
  await ac(YOL);
  const d = page.getByRole('button', { name: 'Dene: Yükleme çizgisi' });
  await d.click();
  const neden = d.locator('xpath=ancestor::li[1]').getByRole('status');
  await expect(neden).toContainText('Bu cihazda animasyonlar kapalı');
  await expect(neden).toBeInViewport();
  expect(await oynayan(page)).toBe(0);
});

test('büyük yazıda düğme yazısı düğmenin, düğme satırın içindedir', async ({ page, ac }) => {
  // "Kapalı" yazısı "Açık"tan geniştir: en dar düzen onunla ölçülür.
  await page.route(/\/api\/ayarlar$/, async (r) => {
    const c = await r.fetch();
    const { ayarlar } = await c.json() as AyarlarCevabi;
    await r.fulfill({ response: c, json: { ayarlar: ayarlar.map((a) => (a.anahtar.startsWith('kabuk.etki-') ? { ...a, deger: false } : a)) } });
  });
  await yazi130(page);
  await ac(YOL);
  await expect(dene(page)).toHaveCount(18);
  expect(await tasanlar(page)).toEqual([]);
  await page.setViewportSize({ width: 320, height: 700 });
  await expect.poll(() => tasanlar(page)).toEqual([]);
});

test('stilde adı geçen her etkinin ayarı vardır', async ({ page, ac }) => {
  await ac(YOL);
  await expect(dene(page)).toHaveCount(18);
  const adlar = await page.evaluate(() => {
    const secici = (k: CSSRule): string => ('cssRules' in k ? [...(k as CSSGroupingRule).cssRules].map(secici).join(' ') : '') + ('selectorText' in k ? String(k.selectorText) : '');
    return [...document.styleSheets].flatMap((s) => [...s.cssRules].map(secici)).flatMap((m) => [...m.matchAll(/data-etki-kapali~="([a-z-]+)"/g)].map((b) => b[1] ?? ''));
  });
  const { ayarlar } = await (await page.request.get('/api/ayarlar')).json() as AyarlarCevabi;
  const tanimli = ayarlar.map((a) => a.anahtar);
  expect(adlar.length).toBeGreaterThan(5);
  expect([...new Set(adlar)].filter((a) => !tanimli.includes(`kabuk.etki-${a}`))).toEqual([]);
});
