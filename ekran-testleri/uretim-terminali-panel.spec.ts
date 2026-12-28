import { binenYazilar, expect, test, yazi130 } from './ortak.ts';
import type { Page } from '@playwright/test';

// 4870 T3b: genişte sağda açık duran panel İşim'i daraltır, örtmez; yatay telefonda içerik solda, eylemler sağdadır.
// Paket ve kayıtlar tarayıcıda uydurulur (ORN- sentetik); yazma gitmez.
const PLAN = [{ id: 1, nom: 'Ø40', tol: '±0.05', min: 39.95, max: 40.05, tool: 'Kumpas', m: 'man', x: 0, y: 0 }, { id: 2, nom: '60', tol: '±0.1', min: 59.9, max: 60.1, tool: 'Kumpas', m: 'man', x: 0, y: 0 }];
const paket = {
  id: 'ekran-panel', no: 'UE-ORN-PANEL', opType: 'cnc', st: {}, partNo: 'ORN-PRC-3', part: 'ORN burç', rev: 'A', op: 'Op 10 · Tornalama', machine: 'ORN-TORNA-1', mc: 'ORN-CNC-02',
  target: 30, cycle: 30, due: '2026-12-31', priority: 'normal', material: '', note: '', files: [], primary: null, plan: PLAN, samp: [{ id: 'n1', when: 'every', n: 5, who: ['op'], items: [1, 2] }], steps: [],
  tmi: { emirId: 9907, isEmriId: 99700, opNo: 10 }, seq: 1, status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Ekran',
};
async function calisan(page: Page, ek: object = {}, state = 'running', adet = { good: 4, scrap: 0 }): Promise<void> {
  const id = `ekran-panel-${test.info().testId}-${String(Date.now())}`;
  await page.addInitScript(() => { localStorage.setItem('arkon:station', JSON.stringify('ORN-TORNA-1')); });
  await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [{ kimlik: id, surum: 1, govde: { ...paket, id, ...ek } }] } }));
  await page.route(/\/api\/arkon\/belgeler\/results(\?.*)?$/, (r) => (r.request().method() === 'GET' ? r.fulfill({ json: { belgeler: [{ kimlik: id, surum: 1,
    govde: { id, no: paket.no, state, good: state === 'running' ? adet.good : 0, scrap: adet.scrap, meas: {}, pins: [], at: Date.now() - 60_000 } }] } }) : r.fulfill({ json: { surum: 2 } })));
  await page.route('**/api/arkon/kayitlar/*/ekle', (r) => r.fulfill({ json: { eklenen: 1 } }));
  await page.route('**/api/uretim-emirleri/*/hatali-kayitlari/iptal-adayi*', (r) => r.fulfill({ json: { kayit: null, engel: null, bitis: null } }));
  await page.route('**/api/arkon/is-emirleri/*/sahne', (r) => r.fulfill({ json: { sahne: null } }));
}
// Ekranda tam görünmeyen (kesilen, kayan ya da başka öğenin altında kalan) öğeler.
const gorunmeyen = (page: Page, secici: string) => page.locator(secici).evaluateAll((l) => l.filter((e) => (e as HTMLElement).offsetParent !== null).flatMap((e) => {
  const r = e.getBoundingClientRect();
  const noktalar = [[r.left + 3, r.top + r.height / 2], [r.right - 3, r.top + r.height / 2], [r.left + r.width / 2, r.top + 3], [r.left + r.width / 2, r.bottom - 3]] as const;
  const tam = r.left >= 0 && r.top >= 0 && r.right <= window.innerWidth && r.bottom <= window.innerHeight
    && noktalar.every(([x, y]) => { const u = document.elementFromPoint(x, y); return u !== null && (e.contains(u) || u.contains(e)); });
  return tam ? [] : [(e.getAttribute('aria-label') ?? e.textContent ?? '').trim().slice(0, 40)];
}));
const TUSLAR = '.tc-ie-eylemler button, .tc-ie-sayi > b, .tc-ay1-simdi button, .tc-ay1-ritim button';

test.describe('çok haneli adet', () => {
  test.use({ hesap: 'ornek.operator1' });
  for (const [iyi, hatali, hedef] of [[100, 10, 300], [1000, 100, 1250], [1200, 120, 5000], [12000, 1150, 45000]] as const) for (const buyuk of [false, true]) test(`hedef ${String(hedef)}: iyi, hatalı, kalan ve toplam birbirine binmez${buyuk ? '; %130 yazıda da' : ''}`, async ({ page, ac }, bilgi) => {
    if (buyuk) await yazi130(page);
    await calisan(page, { target: hedef, tmi: { ...paket.tmi, hatali } }, 'running', { good: iyi, scrap: hatali });
    await ac('/uretim-terminali');
    await expect(page.locator('.tc-ie-sayi > b')).toHaveText(iyi.toLocaleString('tr-TR'), { timeout: 20_000 });
    await expect(page.locator('.tc-ie-adetler dd').first()).toHaveText(hatali.toLocaleString('tr-TR'));
    await expect(page.locator('.tc-ie-adetler')).toContainText((hedef + hatali).toLocaleString('tr-TR'));
    // "Geri al" çıkınca da yer kalır.
    await page.locator('.tc-ie-ana button').first().click();
    await expect(page.locator('.tc-ie-geri')).toBeVisible();
    const boylar: readonly (readonly [number, number])[] = bilgi.project.name === 'g1280' ? [[1280, 800], [1280, 1000], [1280, 720], [1366, 768], [1366, 700], [1280, 768], [1180, 820], [985, 740], [985, 615]] : [[page.viewportSize()!.width, page.viewportSize()!.height]];
    for (const [width, height] of boylar) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(500);
      const ad = `${String(width)}x${String(height)}`;
      expect.soft(await binenYazilar(page, '.tc-ie-sayac', '.tc-ie-sayi > b, .tc-ie-adetler dt, .tc-ie-adetler dd, .tc-ie-geri > *'), ad).toEqual([]);
      // Değmemek yetmez: iki sayının arası boşluk olarak görünür.
      const aralar = await page.locator('.tc-ie-adetler dd').evaluateAll((l) => { const k = l.map((e) => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect(); }); return k.slice(1).map((x, i) => Math.round(x.left - k[i]!.right)); });
      expect.soft(Math.min(...aralar), `${ad} ara ${aralar.join(' ')}`).toBeGreaterThanOrEqual(12);
      expect.soft(await gorunmeyen(page, '.tc-ie-sayi > b, .tc-ie-adetler dd, .tc-ie-ana button'), ad).toEqual([]);
    }
  });
});

test.describe('sağdaki panel', () => {
  test.use({ hesap: 'ornek.operator1' });
  for (const [en, boy, buyuk] of [[1180, 820, false], [1280, 800, false], [1366, 768, false], [1600, 950, true], [1920, 1080, false]] as const) {
    test(`${String(en)}x${String(boy)}${buyuk ? ' %130 yazı' : ''}: panel açıkken sayaç ve bütün tuşlar kaydırmadan görünür, uzun adlı işte de`, async ({ page, ac }, bilgi) => {
      test.skip(bilgi.project.name !== 'g1280', 'pencere boyu testin kendisinde');
      await page.setViewportSize({ width: en, height: boy });
      if (buyuk) await yazi130(page);
      await calisan(page, { part: 'ORN uzun adlı yataklı flanşlı bağlantı burcu', op: 'Op 10 · Tornalama ve iki taraf alın işleme' });
      await ac('/uretim-terminali');
      const panel = page.getByRole('complementary', { name: 'Resim ve ölçü' });
      await expect(panel).toBeVisible({ timeout: 20_000 });
      await page.waitForTimeout(500);
      expect(await gorunmeyen(page, TUSLAR)).toEqual([]);
      // Simge ve yazı tuşun kutusundan taşmaz.
      expect(await page.locator('.tc-ie-eylemler button').evaluateAll((l) => l.filter((e) => {
        const r = document.createRange(); r.selectNodeContents(e);
        const [k, i] = [e.getBoundingClientRect(), r.getBoundingClientRect()];
        return i.top < k.top || i.bottom > k.bottom || i.left < k.left || i.right > k.right;
      }).map((e) => e.textContent))).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
      const once = await page.locator('.tc-ay1-ritim button').evaluateAll((l) => l.map((e) => Math.round(e.getBoundingClientRect().y)));
      await panel.getByRole('button', { name: 'Paneli kapat' }).click();
      await expect(panel).toHaveCount(0);
      expect(await gorunmeyen(page, TUSLAR), 'panel kapalı').toEqual([]);
      expect(await page.locator('.tc-ay1-ritim button').evaluateAll((l, n) => l.slice(0, n).map((e) => Math.round(e.getBoundingClientRect().y)), once.length), 'rıhtım yerinde').toEqual(once);
      await page.reload();
      await expect(page.getByRole('button', { name: 'Paneli aç' }), 'seçim cihazda durur').toBeVisible({ timeout: 20_000 });
    });
  }

  test('rıhtım tuşları paneli değiştirir, pencere açmaz; Pencerede aç resmi büyütür', async ({ page, ac }, bilgi) => {
    test.skip(bilgi.project.name !== 'g1280', 'panel yalnız genişte');
    await page.setViewportSize({ width: 1280, height: 800 });
    await calisan(page);
    await ac('/uretim-terminali');
    const rihtim = page.getByRole('navigation', { name: 'Açılır sekmeler' });
    const panel = (ad: string) => page.getByRole('complementary', { name: ad });
    await expect(panel('Resim ve ölçü')).toBeVisible({ timeout: 20_000 });
    for (const [tus, ad] of [[/^Sıradaki/, 'Sıradaki'], [/^Rota/, 'Rota'], [/^Bildirim/, 'Bildirim']] as const) {
      await rihtim.getByRole('button', { name: tus }).click();
      await expect(panel(ad)).toBeVisible();
      await expect(rihtim.getByRole('button', { name: tus })).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }
    await rihtim.getByRole('button', { name: /^Resim ve ölçü/ }).click();
    await panel('Resim ve ölçü').getByRole('button', { name: 'Pencerede aç' }).click();
    await expect(page.getByRole('dialog', { name: /UE-ORN-PANEL/ })).toBeVisible();
    await expect(page.locator('.tc-ay1-yan'), 'resim iki yerde çizilmez').toHaveCount(0);
  });

  test('başlamamış işte görevin adı okunur, sayaç ve Başlat kaydırmadan görünür', async ({ page, ac }, bilgi) => {
    test.skip(bilgi.project.name !== 'g1280', 'panel yalnız genişte');
    await page.setViewportSize({ width: 1180, height: 820 });
    await calisan(page, {}, 'queued');
    const madde = (id: number, ad: string) => ({ id, sira: id, ad, aciklama: null, asama: 'on_hazirlik', zorunlu: true, kontrol: null, tamam: false, tamamlayan: null, tamamlanma: null, kanit: null, gecenNot: null, buNot: null, talimat: null });
    await page.route('**/api/adimli-emirler/9907/hazirlik', (r) => r.fulfill({ json: { maddeler: [], muafiyetler: [], isEmirleri: [] } }));
    await page.route('**/api/uretim-emirleri/9907*', (r) => r.fulfill({ json: { adimlar: [madde(1, 'ORN aparatı bağla'), madde(2, 'ORN ikinci madde')] } }));
    await ac('/uretim-terminali');
    const gorev = page.locator('.tc-ie-sol .tc-ay1-gorev');
    await expect(gorev.getByText('ORN aparatı bağla')).toBeVisible({ timeout: 20_000 });
    await expect(gorev.getByRole('button', { name: '1 görev daha' })).toBeVisible();
    await expect(page.getByRole('complementary', { name: 'Resim ve ölçü' })).toBeVisible();
    expect(await gorev.locator('b').first().evaluate((e) => [e.scrollWidth - e.clientWidth, e.scrollHeight - e.clientHeight].every((f) => f <= 1))).toBe(true);
    expect(await gorunmeyen(page, TUSLAR)).toEqual([]);
  });

  for (const [en, boy, buyuk] of [[1024, 768, false], [1280, 640, false], [1280, 800, true]] as const) {
    test(`${String(en)}x${String(boy)}${buyuk ? ' %130 yazı' : ''}: panel sığmaz, bugünkü düzen kalır`, async ({ page, ac }, bilgi) => {
      test.skip(bilgi.project.name !== 'g1280', 'pencere boyu testin kendisinde');
      await page.setViewportSize({ width: en, height: boy });
      if (buyuk) await yazi130(page);
      await calisan(page);
      await ac('/uretim-terminali');
      await expect(page.getByRole('button', { name: /İyi \+1/ }).first()).toBeEnabled({ timeout: 20_000 });
      await expect(page.locator('.tc-ay1-yan')).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Paneli aç' })).toHaveCount(0);
    });
  }
});

test.describe('yatay telefon', () => {
  test.use({ hesap: 'ornek.operator1' });
  for (const [en, boy, buyuk] of [[740, 360, false], [667, 375, false], [844, 390, false], [844, 390, true]] as const) {
    test(`${String(en)}x${String(boy)}${buyuk ? ' %130 yazı' : ''}: sekmeler, iş ve sayaç solda, tuşlar ve iş akışı sağda; ölçü kutusu ve Kaydet kaydırmadan görünür`, async ({ page, ac }, bilgi) => {
      test.skip(bilgi.project.name !== 'g360', 'pencere boyu testin kendisinde');
      await page.setViewportSize({ width: en, height: boy });
      if (buyuk) await yazi130(page);
      await calisan(page);
      await ac('/uretim-terminali');
      await expect(page.getByRole('button', { name: /İyi \+1/ }).first()).toBeEnabled({ timeout: 20_000 });
      await page.waitForTimeout(300);
      expect(await gorunmeyen(page, '.tc-ay1-alt button, .tc-ie-sayi > b')).toEqual([]);
      const [sol, sag] = await Promise.all([page.locator('.tc-ay1-gorunum').boundingBox(), page.locator('.tc-ay1-alt').boundingBox()]);
      if (!sol || !sag) throw new Error('sütunlar ölçülemedi');
      expect(sol.x + sol.width).toBeLessThanOrEqual(sag.x);
      const sekmeler = page.getByRole('navigation', { name: 'Terminal görünümleri' });
      await sekmeler.getByRole('button', { name: /^Resim ve ölçü/ }).click();
      await page.locator('.tc-ay1-olculer-satir').first().click();
      await expect(page.getByLabel('Ölçülen değer')).toBeVisible();
      await page.getByLabel('Ölçülen değer').focus();
      expect(await gorunmeyen(page, '.tc-ay1-alt button, .tc-olcu-giris input, .tc-olcu-giris button')).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    });
  }
});
