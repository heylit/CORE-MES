import { expect, test } from './ortak.ts';

// 4292: Hazırlık listesi (Üretim Emirleri ikinci menüsü). Satır açık adım, sütun gereken madde; geniş ekranda tablo, telefonda kart.
// Örnek emirler ORN tohumundandır.
const MADDELER = ['cnc', 'cizim', 'yayin', 'rota', 'malzeme', 'takim-omru', 'takim-hazirla', 'makine', 'talimat', 'aparat', 'olcu-aleti', 'ayna', 'sifir-noktasi', 'kontrol-plani', 'sertifika', 'irsaliye', 'kenar-sarti', 'el-aleti', 'depo-yeri', 'ambalaj', 'paket-etiketi', 'talimat-okundu'];
const ELLE = { tur: 'hazir', gerekce: 'ORN gerekçe', kisiAdi: 'ORN-Kişi', zaman: '2026-12-08T09:00:00.000Z' };
const COK_MADDELI = {
  yazabilir: true,
  emirler: [{
    emirId: 9001, emirNo: 'MM-ORN-09001', urun: { kod: 'MM-ORN-09001', ad: 'ORNEK Mil' }, durum: 'planli', teslim: null,
    adimlar: [{
      isEmriId: 90011, opNo: 10, ad: 'CNC torna', durum: 'bekliyor', hedef: 10, yapilan: 0, yuzde: 0, sistemStatusu: 'baslayabilir', elle: null, sablondanFark: 0,
      maddeler: MADDELER.map((m) => (m === 'aparat' ? { madde: m, hal: 'tamam', ham: 'eksik', elle: ELLE } : { madde: m, hal: m === 'cnc' ? 'eksik' : 'tamam', ham: m === 'cnc' ? 'eksik' : 'tamam', elle: null })),
    }],
  }],
};

test.describe('yetkili', () => {
  test.use({ hesap: 'ornek.planlama' });

  test('ikinci menüden açılır; tablo ya da kart, hücre parmak boyunda, sayfa yatay taşmaz', async ({ page, ag, ac }) => {
    await ac('/uretim-emirleri');
    await page.getByRole('link', { name: 'Hazırlık listesi' }).first().click();
    await expect(page).toHaveURL(/\/uretim-emirleri\/hazirlik-listesi$/);
    await expect(page.getByRole('status').filter({ hasText: /adım/ })).toHaveText(/^\d+ adım, \d+ adımda \d+ eksik/);
    const telefon = (page.viewportSize()?.width ?? 1280) < 768;
    if (telefon) {
      const kart = page.getByRole('article').first();
      await expect(kart).toBeVisible();
      await expect(page.getByRole('table', { name: 'Hazırlık listesi' })).toHaveCount(0);
      expect((await kart.locator('.tc-hl-dugme').first().boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    } else {
      const tablo = page.getByRole('table', { name: 'Hazırlık listesi' });
      await expect(tablo).toBeVisible();
      const hucre = tablo.locator('.tc-hl-dugme').first();
      const k = await hucre.boundingBox();
      expect(Math.min(k?.width ?? 0, k?.height ?? 0)).toBeGreaterThanOrEqual(44);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'sayfa yatay taşmaz').toBeLessThanOrEqual(0);
    expect(ag.hatalar).toEqual([]);
    expect(ag.yazmalar, 'okuma yazmaz').toEqual([]);
  });

  test('tablo sağa kayınca adım sütunu ve başlığı yerinde kalır; elle değerli hücre sütunu genişletmez', async ({ page, ac }) => {
    test.skip((page.viewportSize()?.width ?? 1280) < 768, 'telefonda kart');
    // Tohumda elle değer yok: yirmi iki maddeli bir adım ve elle hazır yazılmış bir hücre sahte cevapla verilir.
    await page.route('**/api/adimli-emirler/adim-matrisi', (r) => r.fulfill({ json: COK_MADDELI }));
    await ac('/uretim-emirleri/hazirlik-listesi');
    await expect(page.getByRole('button', { name: /Aparat Hazır, elle yazıldı/ })).toBeVisible();
    const kap = page.locator('.tc-hl-kap');
    await expect(kap).toBeVisible();
    const adim = page.locator('th.tc-hl-adim').first();
    const once = await adim.boundingBox();
    await kap.evaluate((e) => { e.scrollLeft = e.scrollWidth; });
    expect(await kap.evaluate((e) => e.scrollLeft), 'tablo kayar').toBeGreaterThan(0);
    await expect(page.getByText(/22 madde sütunu; tablo sağa kayar/)).toBeVisible();
    expect((await adim.boundingBox())?.x).toBe(once?.x);
    expect((await page.locator('thead .tc-hl-adim-bas').boundingBox())?.x).toBe(once?.x);
    // Madde sütunları eşit: hiçbir madde başlığı ötekilerden geniş değil (E köşede, ayrı düğme yok).
    const genislikler = await page.locator('th.tc-hl-madde-bas').evaluateAll((l) => l.map((t) => Math.round(t.getBoundingClientRect().width)));
    expect(Math.max(...genislikler) - Math.min(...genislikler)).toBeLessThanOrEqual(1);
  });

  test('hücreye dokununca şerit açılır; seçili hücre şeridin altında bir satır payıyla görünür', async ({ page, ac }) => {
    test.skip((page.viewportSize()?.width ?? 1280) < 768, 'telefonda şerit altta');
    // Alçak ekranda gerekçe şeridi uzun: şerit yapışınca tablonun üstünü örter.
    await page.setViewportSize({ width: page.viewportSize()?.width ?? 1280, height: 800 });
    await ac('/uretim-emirleri/hazirlik-listesi');
    await page.getByRole('button', { name: /: Terminale gönderildi Eksik \(dokununca onaylanır\)$/ }).first().click();
    const secili = page.locator('.tc-hl-dugme[aria-pressed="true"]');
    await expect(secili).toHaveCount(1);
    await expect(page.getByLabel('Gerekçe')).toBeVisible();
    await expect.poll(async () => {
      const serit = await page.locator('.tc-am-seritlar').boundingBox();
      const h = await secili.boundingBox();
      return (h?.y ?? 0) - ((serit?.y ?? 0) + (serit?.height ?? 0));
    }, { message: 'hücre şeridin altında, arada en az bir satır' }).toBeGreaterThanOrEqual(44);
    const h = await secili.boundingBox();
    expect((h?.y ?? 0) + (h?.height ?? 0), 'hücre ekranda').toBeLessThanOrEqual(page.viewportSize()?.height ?? 0);
  });

  test('yüklenirken "Yükleniyor"', async ({ page, ac }) => {
    let birak: () => void = () => undefined;
    const bekle = new Promise<void>((r) => { birak = r; });
    await page.route('**/api/adimli-emirler/adim-matrisi', async (r) => { await bekle; await r.fallback(); });
    await ac('/uretim-emirleri/hazirlik-listesi');
    await expect(page.getByRole('status').filter({ hasText: 'Yükleniyor' }).first()).toBeVisible();
    birak();
    await expect(page.getByRole('status').filter({ hasText: /adım/ })).toHaveText(/^\d+ adım/);
  });
});

test.describe('yetkisiz', () => {
  test.use({ hesap: 'ornek.operator1' });

  test('Adım Durumu yetkisi olmayan kişi listeyi göremez', async ({ page, ac }) => {
    await ac('/uretim-emirleri/hazirlik-listesi');
    await expect(page.getByRole('alert').or(page.getByText(/yetki/i)).first()).toBeVisible();
    await expect(page.getByRole('table', { name: 'Hazırlık listesi' })).toHaveCount(0);
    await expect(page.getByRole('article')).toHaveCount(0);
  });
});
