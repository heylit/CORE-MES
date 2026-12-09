import { expect, test } from './ortak.ts';
import type { Page } from '@playwright/test';

// Rota şeridi elle kayar: çok adımlı rotada kartlar sabit genişlikte, yazı kesilmez, bu adım ortada açılır; sayfa yatay taşmaz.
// İş kartlarında işin yeri (istasyon ve makine) yazar. Paket ve adım durumu tarayıcıda uydurulur (ORN- sentetik); yazma gitmez.
const paket = (no: string, isEmriId: number, op: string, mc: string) => ({
  id: `ekran-rota-${String(isEmriId)}`, no, opType: 'cnc', st: {}, partNo: 'ORN-PRC-1', part: 'ORN gövde', rev: 'A', op,
  machine: 'ORN-TORNA-1', mc, target: 10, cycle: 30, due: '2026-12-01', priority: 'normal', material: '', note: '', files: [], primary: null,
  plan: [], steps: [], tmi: { emirId: 9902, isEmriId, opNo: 50 },
  status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Ekran',
});
const ADLAR = ['Testere kesim', 'Tornalama', 'Tornalama 2. bağlama', 'Çapak alma ve ara kontrol', 'Freze (CNC) 5 eksen', 'Delik delme ve kılavuz çekme',
  'Isıl işlem (fason)', 'Koordinat ölçüm (CMM)', 'Yıkama, paketleme ve sevk hazırlık'];
const adimlar = ADLAR.map((ad, i) => ({
  isEmriId: 99100 + i, opNo: (i + 1) * 10, ad, statu: i < 4 ? 'bitti' : i === 4 ? 'baslayabilir' : i === 6 ? 'malzeme' : 'onceki',
  elle: false, yuzde: i < 4 ? 100 : 0, nedenler: [], tedarik: [],
}));

// Talimatlar (3338-4 a): üç aşama, zorunlu ve ölçüm maddesi; emir ayrıntısının yalnız adımları okunur.
const talimat = (id: number, ad: string, asama: string, ek: Record<string, unknown> = {}) => ({
  id, sira: id, ad, aciklama: null, asama, zorunlu: false, kontrol: null, tamam: false, tamamlayan: null, tamamlanma: null, kanit: null,
  gecenNot: null, buNot: null, talimat: null, ...ek,
});
const TALIMATLAR = [
  talimat(1, 'Bağlama aparatını ORN-APR-12 ile değiştir', 'on_hazirlik', { zorunlu: true }),
  talimat(2, 'Sıfır noktasını probla', 'hazirlik', { zorunlu: true, kontrol: { tur: 'olcum', ad: 'Z', alt: -0.02, ust: 0.02, birim: 'mm' } }),
  talimat(3, 'T05 takım boyunu kontrol et', 'hazirlik', { tamam: true }),
  talimat(4, 'İlk parçayı kaliteye bildir', 'uretim', { zorunlu: true }),
  talimat(5, 'Her 5 parçada deliği tampon mastarla kontrol et', 'uretim'),
  talimat(6, 'Aparatı söküp rafa koy', 'bitis', { zorunlu: true }),
];

async function kur(page: Page): Promise<void> {
  await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [
    { kimlik: 'ekran-rota-99104', surum: 1, govde: paket('UE-ORN-50', 99104, 'Op 50 · Freze (CNC) 5 eksen', '') },
    { kimlik: 'ekran-rota-99105', surum: 1, govde: paket('UE-ORN-60', 99105, 'Op 60 · Delik delme', 'ORN-CNC-02') },
  ] } }));
  await page.route('**/api/adimli-emirler/9902/adim-durumu/terminal', (r) => r.fulfill({ json: { emirId: 9902, adimlar } }));
  await page.route('**/api/adimli-emirler/9902/hazirlik', (r) => r.fulfill({ json: { maddeler: [], muafiyetler: [], isEmirleri: [] } }));
  // Malzeme göstergesi: istasyonda 3,6 m, bir adet 0,4 m (9 adetlik), kalan 10 adet.
  await page.route('**/api/stok/teslim-kutusu/is-malzemeleri*', (r) => r.fulfill({ json: { isler: [{
    uretimEmriId: 9902, emirNo: 'UE-ORN', opNo: 60, adimAd: 'Delik delme', calisiyor: false, kalanAdet: 10,
    malzemeler: [{ malzemeId: 1, kod: 'ORN-CUBUK-40', ad: null, birim: 'm', birAdet: '0.400', gereken: '4.000', istasyonda: '3.600', eksik: false, yerler: [], istek: null, tasinan: false }],
  }] } }));
  await page.route('**/api/uretim-emirleri/9902', (r) => r.fulfill({ json: { adimlar: TALIMATLAR } }));
  await page.route('**/api/arkon/is-emirleri/*/sahne', (r) => r.fulfill({ json: { sahne: null } }));
  await page.route('**/api/uretim-emirleri/9902/is-emirleri/*/sartnameler', (r) => r.fulfill({ json: { isEmriId: 0, sartnameler: [] } }));
}

// 3883 A3: geniş düzende bilgi paneli. Satırda yalnız bu adım ortada; komşular fareyle üstüne gelince açılır; ok satırı kaydırır.
// Sıradaki işlerde ekrandaki iş ortada; sayfa yatay taşmaz; sayacın iki yanındaki göstergeler üst üste binmez.
// 3986 a: Elde hapı geniş sayaçta kadranın solunda, dar sayaçta altındadır; ikisinde de kadrana binmez.
const ayri = (a: { x: number; y: number; width: number; height: number }, b: typeof a) => a.x + a.width <= b.x + 1 || a.y >= b.y + b.height - 1;

async function genisPanel(page: Page, proje: string): Promise<void> {
  const rota = page.getByRole('region', { name: 'Rota', exact: true });
  const bu = rota.locator('li[data-yer="bu"]');
  await expect(rota.locator('li[aria-current="step"]')).toContainText(/Op (50|60)/);
  await expect(bu).toBeVisible();
  const ilk = (await bu.locator('button > b').textContent()) ?? '';
  const ortada = async () => {
    const [k, s] = await Promise.all([bu.boundingBox(), rota.getByRole('list').boundingBox()]);
    return k && s ? Math.abs(k.x + k.width / 2 - (s.x + s.width / 2)) : 999;
  };
  await page.mouse.move(0, 0);
  await expect(rota.locator('li[data-yer="yan"]').first()).toBeHidden();
  await expect.poll(ortada).toBeLessThan(3);
  await rota.hover();
  await expect(rota.locator('li[data-yer="yan"]').first()).toBeVisible();
  await expect.poll(ortada).toBeLessThan(3);
  const ok = rota.getByRole('button', { name: 'Sonraki adım' });
  const k = await ok.boundingBox();
  expect(k!.width).toBeGreaterThanOrEqual(44);
  await ok.click();
  await expect(bu.locator('button > b')).not.toHaveText(ilk);
  await expect(rota.locator('li[aria-current="step"]')).toHaveAttribute('data-yer', 'yan');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  const sira = page.getByRole('region', { name: 'Sıradaki işler' });
  await expect(sira.getByRole('button', { name: /· ekranda$/ })).toBeVisible();
  const [malzeme, kadran] = await Promise.all([page.getByRole('meter', { name: 'Elde %90' }).boundingBox(), page.locator('.tc-sp').first().boundingBox()]);
  expect(malzeme && kadran ? ayri(malzeme, kadran) : false, 'Elde kutusu sayı paneline biniyor').toBe(true);
  await expect(page.getByRole('meter', { name: /^Üretilen %/ })).toBeVisible();
  const klasor = process.env['TMIV2_EKRAN_GORUNTU']?.trim();
  if (klasor) await page.screenshot({ path: `${klasor}/rota-${proje}.png` });
}

test.describe('rota şeridi elle kayar', () => {
  test.use({ hesap: 'ornek.operator1' });
  test('9 adımda bu adım ortada, kart yazısı kesilmez, sayfa taşmaz; iş kartında istasyon ve makine', async ({ page, ag, ac }, bilgi) => {
    await kur(page);
    await ac('/uretim-terminali');
    await expect(page.getByRole('region', { name: /^Rota(: 4\/9 adım bitti|$)/ }).first()).toBeVisible({ timeout: 15_000 });
    // 3883 A3: geniş düzende rota, bilgi panelinin bir satırıdır; şerit yalnız dar düzende.
    if (await page.locator('.tc-ay1-bp').isVisible()) { await genisPanel(page, bilgi.project.name); expect(ag.hatalar).toEqual([]); return; }
    const rota = page.getByRole('region', { name: /^Rota: 4\/9 adım bitti/ });
    const ol = rota.getByRole('list');
    const bu = rota.locator('li[aria-current="step"]');
    await expect(bu).toContainText(/OP (50|60)/);
    // Bu adım şeridin ortasında ve tamamen görünür.
    await expect.poll(async () => {
      const [k, s] = await Promise.all([bu.boundingBox(), ol.boundingBox()]);
      return k && s ? Math.abs(k.x + k.width / 2 - (s.x + s.width / 2)) : 999;
    }).toBeLessThan(3);
    // Adım adı kartta yazar (alçak telefon dışında).
    await expect(bu.locator('.tc-ra-ad')).toBeVisible();
    // Kartlar eşit genişlikte; adın iki satırı kesilmeden sığar (taşan yükseklik yok).
    const olcu = await rota.locator('li').evaluateAll((l) => l.map((x) => {
      const ad = x.querySelector('.tc-ra-ad') as HTMLElement;
      return { g: Math.round(x.getBoundingClientRect().width), tasma: ad.scrollHeight - ad.clientHeight, yatay: ad.scrollWidth - ad.clientWidth };
    }));
    expect(new Set(olcu.map((o) => o.g)).size).toBe(1);
    for (const o of olcu) { expect(o.tasma).toBeLessThanOrEqual(1); expect(o.yatay).toBeLessThanOrEqual(0); }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    // Ok düğmeleri yalnız geniş düzende; darda şerit parmakla kayar.
    const ok = rota.getByRole('button', { name: 'Sonraki adımlar' });
    if (await ok.isVisible()) {
      const k = await ok.boundingBox();
      expect(k!.width).toBeGreaterThanOrEqual(44);
      expect(k!.height).toBeGreaterThanOrEqual(44);
      const once = await ol.evaluate((x) => x.scrollLeft);
      await ok.click();
      await expect.poll(() => ol.evaluate((x) => x.scrollLeft)).toBeGreaterThan(once);
    }
    // 3338-6 a: üstte istasyonun işleri; ekrandaki iş şeridin ortasında. Çark yok; malzeme ve üretilen göstergeleri üst üste binmez.
    // 3714: şerit boş pay bırakmaz; baştaki ya da sondaki iş kaydırmanın el verdiği kadar ortalanır ve tam görünür.
    const sira = page.getByRole('region', { name: 'Sıradaki işler' });
    await expect(sira).toBeVisible();
    await expect(page.getByRole('region', { name: 'İş ve makine çarkı' })).toHaveCount(0);
    const ekranda = sira.getByRole('button', { name: /· ekranda$/ });
    await expect.poll(() => sira.getByRole('list').evaluate((ol: HTMLElement) => {
      const li = ol.querySelector(':scope > li:has([data-ekranda])');
      if (!li) return 999;
      const k = li.getBoundingClientRect(), s = ol.getBoundingClientRect();
      const istenen = ol.scrollLeft + k.left + k.width / 2 - (s.left + s.width / 2);
      const sinirli = Math.max(0, Math.min(istenen, ol.scrollWidth - ol.clientWidth));
      const gorunur = k.left >= s.left - 1 && k.right <= s.right + 1;
      return gorunur ? Math.abs(sinirli - ol.scrollLeft) : 998;
    })).toBeLessThan(3);
    await expect(ekranda).toBeVisible();
    const [malzeme, kadran] = await Promise.all([page.getByRole('meter', { name: 'Elde %90' }).boundingBox(), page.locator('.tc-sp').first().boundingBox()]);
    expect(malzeme && kadran ? ayri(malzeme, kadran) : false, 'Elde kutusu sayı paneline biniyor').toBe(true);
    // Sayacın çevresinde Elde (malzeme, 9 / 10 adetlik) ve üretilen göstergesi.
    await expect(page.getByRole('meter', { name: 'Elde %90' })).toBeVisible();
    await expect(page.getByRole('meter', { name: /^Üretilen %/ })).toBeVisible();
    const klasor = process.env['TMIV2_EKRAN_GORUNTU']?.trim();
    if (klasor) {
      await ol.evaluate((x: HTMLElement) => { const l = x.querySelector('li[aria-current="step"]') as HTMLElement; x.scrollLeft = l.offsetLeft - x.offsetLeft - (x.clientWidth - l.offsetWidth) / 2; });
      await page.screenshot({ path: `${klasor}/rota-${bilgi.project.name}.png` });
    }
    // İş kartında işin yeri: istasyon üst çubukta, makine bakılan kartta; makinesi seçilmemiş işte bu açıkça yazar.
    if (bilgi.project.name === 'g1280') {
      const yer = sira.locator('.tc-ay1-sk-ayrinti').first();
      await expect(yer).toBeVisible();
      await expect(yer).toContainText(/Tezgâh\s*(ORN-CNC-02|Makine seçilmedi)/);
    }
    expect(ag.hatalar).toEqual([]);
    expect(ag.yazmalar.filter((y) => !y.includes('/arkon/iletiler'))).toEqual([]);
  });

  test('Talimatlar: üç grup, açık olan işin durumundan; zorunlu eksik Başlat altında yazar; sayfa taşmaz', async ({ page, ag, ac }, bilgi) => {
    await kur(page);
    await ac('/uretim-terminali');
    await expect(page.getByRole('region', { name: /^Rota(: 4\/9 adım bitti|$)/ }).first()).toBeVisible({ timeout: 15_000 });
    // 4294: telefonda ve dik tablette Talimat Daha penceresinde.
    const daha = page.getByRole('navigation', { name: 'Terminal görünümleri' }).getByRole('button', { name: 'Daha' });
    if (await daha.isVisible()) {
      await daha.click();
      await page.getByRole('dialog', { name: 'Diğer görünümler' }).getByRole('button', { name: /Talimat/ }).click();
    } else await page.getByRole('tab', { name: /^Talimatlar/ }).first().click();
    const once = page.getByRole('button', { name: /^Başlamadan önce/ });
    await expect(once).toBeVisible();
    await expect(page.getByRole('button', { name: /^Üretim sırasında/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Bitince/ })).toBeVisible();
    await expect(page.getByText('Sıfır noktasını probla')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    const kutu = await page.getByRole('button', { name: 'Bağlama aparatını ORN-APR-12 ile değiştir · zorunlu' }).boundingBox();
    expect(kutu!.width).toBeGreaterThanOrEqual(44);
    // Dar düzende alt gezinmenin yazıları kesilmez.
    const gezinme = page.getByRole('navigation', { name: 'Terminal görünümleri' });
    if (await gezinme.isVisible()) {
      const tasan = await gezinme.getByRole('button').evaluateAll((l) => l.filter((x) => x.scrollWidth > x.clientWidth + 1).map((x) => x.textContent));
      expect(tasan).toEqual([]);
    }
    const klasor = process.env['TMIV2_EKRAN_GORUNTU']?.trim();
    if (klasor) await page.screenshot({ path: `${klasor}/talimat-${bilgi.project.name}.png` });
    // Ölçüm maddesi açılınca değer alanı ve Tamam; sınır dışı değer uyarılır, yazma gitmez.
    await page.getByRole('button', { name: 'Sıfır noktasını probla · zorunlu' }).click();
    await page.getByRole('textbox', { name: 'Sıfır noktasını probla · Z' }).fill('0,05');
    await expect(page.getByText('Sınır dışı (-0,02–0,02 mm) · yine kaydedilir')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Tamam', exact: true })).toBeEnabled();
    if (klasor) await page.screenshot({ path: `${klasor}/olcum-${bilgi.project.name}.png` });
    expect(ag.hatalar).toEqual([]);
    expect(ag.yazmalar.filter((y) => !y.includes('/arkon/iletiler'))).toEqual([]);
  });
});
