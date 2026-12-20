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
  await page.route('**/api/stok/teslim-kutusu/istasyon-sepetleri*', (r) => r.fulfill({ json: { gelen: { bekleyen: [], yolda: [] }, cikan: [], edilen: [] } }));
  await page.route('**/api/uretim-emirleri/9902', (r) => r.fulfill({ json: { adimlar: TALIMATLAR } }));
  await page.route('**/api/arkon/is-emirleri/*/sahne', (r) => r.fulfill({ json: { sahne: null } }));
  await page.route('**/api/arkon/is-emirleri/*/talimat-medyasi', (r) => r.fulfill({ json: { adimlar: [] } }));
  await page.route('**/api/uretim-emirleri/9902/is-emirleri/*/sartnameler', (r) => r.fulfill({ json: { isEmriId: 0, sartnameler: [] } }));
  // 4320 D4: Talimatlar'ın üstündeki önceki üretimden notlar şeridi; bu sahte emirde not yok.
  await page.route('**/api/uretim-emirleri/9902/is-emirleri/*/ders-seridi', (r) => r.fulfill({ json: { malzemeNo: null, bilgiSayisi: 0, uygulanmali: [], onaylayabilir: true } }));
}

// 3883 A3: geniş düzende bilgi paneli. Satırda yalnız bu adım ortada; komşular fareyle üstüne gelince açılır; ok satırı kaydırır.
// Sıradaki işlerde ekrandaki iş ortada; sayfa yatay taşmaz; sayacın iki yanındaki göstergeler üst üste binmez.
// 3986 a, 4564: Giren tüpü sayacın altındadır; kadrana binmez.
// 4564: Elde artık Giren tüpündedir; malzeme 9 adetlik, kalan 10 adet.
const GIREN = /^Teslim al: giren, elde 9 \(1 eksik\)/;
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
  const [malzeme, kadran] = await Promise.all([page.getByRole('button', { name: GIREN }).boundingBox(), page.locator('.tc-sp').first().boundingBox()]);
  expect(malzeme && kadran ? ayri(malzeme, kadran) : false, 'Giren tüpü sayı paneline biniyor').toBe(true);
  await expect(page.getByRole('button', { name: /^Teslim et: çıkan/ })).toBeVisible();
  const klasor = process.env['TMIV2_EKRAN_GORUNTU']?.trim();
  if (klasor) await page.screenshot({ path: `${klasor}/rota-${proje}.png` });
}

test.describe('rota şeridi elle kayar', () => {
  test.use({ hesap: 'ornek.operator1' });
  test('9 adımda: genişte bu adım ortada, kart yazısı kesilmez, iş kartında istasyon ve makine; telefonda rota tek satır, dilimler taşmaz; sayfa taşmaz', async ({ page, ag, ac }, bilgi) => {
    await kur(page);
    await ac('/uretim-terminali');
    await expect(page.getByRole('region', { name: /^Rota(: 4\/9 adım bitti|$)/ }).or(page.getByRole('button', { name: /^Rota: 4\/9 / })).first()).toBeVisible({ timeout: 15_000 });
    // 3883 A3: geniş düzende rota, bilgi panelinin bir satırıdır; şerit yalnız dar düzende.
    if (await page.locator('.tc-ay1-bp').isVisible()) { await genisPanel(page, bilgi.project.name); expect(ag.hatalar).toEqual([]); return; }
    // 4294 (sürüm 3 a; 3136 a ve 3338-6 a yerine): telefon ve dik tablette tam ekranda rota tek satır düğmedir; dokuz adımın dilimi
    // satırdan taşmaz, bu adım işaretli; sıra şeridi ve çark yok (işler İşler sekmesinde, adım kartları Rota sekmesinde).
    const rota = page.getByRole('button', { name: /^Rota: 4\/9 adım tamamlandı · Bu adım: / });
    await expect(rota).toBeVisible();
    await expect(rota.locator('li')).toHaveCount(9);
    await expect(rota.locator('li[aria-current="step"]')).toHaveAttribute('title', /^OP (50|60) · /);
    const dilimTasmasi = await rota.locator('li').evaluateAll((l) => {
      const r = l[0]!.closest('button')!.getBoundingClientRect();
      return l.map((x) => x.getBoundingClientRect()).filter((k) => k.left < r.left - 1 || k.right > r.right + 1).length;
    });
    expect(dilimTasmasi, 'satırdan taşan adım dilimi').toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await expect(page.getByRole('region', { name: 'Sıradaki işler' })).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'İş ve makine çarkı' })).toHaveCount(0);
    const [malzeme, kadran] = await Promise.all([page.getByRole('button', { name: GIREN }).boundingBox(), page.locator('.tc-sp').first().boundingBox()]);
    expect(malzeme && kadran ? ayri(malzeme, kadran) : false, 'Giren tüpü sayı paneline biniyor').toBe(true);
    // 4564: sayacın altında iki tüp; Giren'de Elde malzemenin yettiği adet (9, kalan 10 adete 1 eksik).
    await expect(page.getByRole('button', { name: /^Teslim et: çıkan/ })).toBeVisible();
    const klasor = process.env['TMIV2_EKRAN_GORUNTU']?.trim();
    if (klasor) await page.screenshot({ path: `${klasor}/rota-${bilgi.project.name}.png` });
    expect(ag.hatalar).toEqual([]);
    expect(ag.yazmalar.filter((y) => !y.includes('/arkon/iletiler'))).toEqual([]);
  });

  test('Talimatlar: üç grup, açık olan işin durumundan; zorunlu eksik Başlat altında yazar; sayfa taşmaz', async ({ page, ag, ac }, bilgi) => {
    await kur(page);
    await ac('/uretim-terminali');
    await expect(page.getByRole('region', { name: /^Rota(: 4\/9 adım bitti|$)/ }).or(page.getByRole('button', { name: /^Rota: 4\/9 / })).first()).toBeVisible({ timeout: 15_000 });
    // 4294: telefonda ve dik tablette Talimat Daha penceresinde.
    const daha = page.getByRole('navigation', { name: 'Terminal görünümleri' }).getByRole('button', { name: 'Daha' });
    if (await daha.isVisible()) {
      await daha.click();
      await page.getByRole('dialog', { name: 'Diğer görünümler' }).getByRole('button', { name: /Talimat/ }).click();
    } else await page.getByRole('navigation', { name: 'Açılır sekmeler' }).getByRole('button', { name: /^Talimatlar/ }).click();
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
