import { expect, test, yazi130 } from './ortak.ts';
import type { Page } from '@playwright/test';

// 4152: genişte sayacın çevresindeki uyarılar (numune planı "İlk parça · Sırası gelmedi", talimat eksiği, bekleyen ya da reddedilen
// işlem) üstteki Bildirimler satırındadır; sol üretim sütunu uyarı gelip gidince uzamaz, kaydırma açılmaz. Satır simgeleri sayı gösterir.
// Paket, adımlar ve talimatlar tarayıcıda uydurulur (ORN- sentetik); yazma gitmez.
const paket = {
  id: 'ekran-bildirim-99300', no: 'UE-ORN-BLD', opType: 'cnc', st: {}, partNo: 'ORN-PRC-2', part: 'ORN flanş', rev: 'A', op: 'Op 30 · Freze (CNC)',
  machine: 'ORN-TORNA-1', mc: 'ORN-CNC-02', target: 30, cycle: 30, due: '2026-12-31', priority: 'normal', material: '', note: '', files: [],
  primary: null, plan: [{ id: 1, nom: 'Ø10', freq: 'İlk parça' }, { id: 2, nom: 'L20', freq: 'İlk parça' }], steps: [],
  tmi: { emirId: 9904, isEmriId: 99300, opNo: 30 },
  seq: 1, status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Ekran',
};
// 4152 E: aynı emrin sonraki adımı (Op 40) ve başka emrin işi (Op 20, emrin Op 10'u başka istasyonda sürüyor) sırada.
const paket2 = { ...paket, id: 'ekran-bildirim-99299', no: 'UE-ORN-BLD-40', op: 'Op 40 · Çapak alma', tmi: { emirId: 9904, isEmriId: 99400, opNo: 40 }, seq: 2, due: '2027-01-02' };
const paket3 = { ...paket, id: 'ekran-bildirim-99298', no: 'UE-ORN-MIL', partNo: 'ORN-PRC-7', part: 'ORN mil', op: 'Op 20 · Torna', tmi: { emirId: 9905, isEmriId: 99520, opNo: 20 }, seq: 3, due: '2027-01-03' };
const adim = (isEmriId: number, opNo: number, ad: string, statu: string, yuzde = 0) => ({ isEmriId, opNo, ad, statu, elle: false, yuzde, nedenler: [], tedarik: [] });
const talimat = (id: number, ad: string, asama: string) => ({
  id, sira: id, ad, aciklama: null, asama, zorunlu: true, kontrol: null, tamam: false, tamamlayan: null, tamamlanma: null, kanit: null, gecenNot: null, buNot: null, talimat: null,
});

async function kur(page: Page): Promise<void> {
  await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [paket, paket2, paket3].map((p) => ({ kimlik: p.id, surum: 1, govde: p })) } }));
  await page.route('**/api/adimli-emirler/9904/adim-durumu/terminal', (r) => r.fulfill({ json: { emirId: 9904, adimlar: [
    adim(99100, 10, 'Testere kesim', 'bitti'), adim(99200, 20, 'Torna', 'bitti'), adim(99300, 30, 'Freze (CNC)', 'baslayabilir'), adim(99400, 40, 'Çapak alma', 'onceki'),
  ] } }));
  await page.route('**/api/adimli-emirler/9905/adim-durumu/terminal', (r) => r.fulfill({ json: { emirId: 9905, adimlar: [
    adim(99510, 10, 'Testere kesim', 'baslayabilir', 55), adim(99520, 20, 'Torna', 'onceki'), adim(99530, 30, 'Taşlama', 'onceki'),
  ] } }));
  await page.route('**/api/adimli-emirler/9904/hazirlik', (r) => r.fulfill({ json: { maddeler: [], muafiyetler: [], isEmirleri: [] } }));
  await page.route('**/api/uretim-emirleri/9904', (r) => r.fulfill({ json: { adimlar: [talimat(1, 'ORN aparatı bağla', 'on_hazirlik')] } }));
  await page.route('**/api/arkon/is-emirleri/*/sahne', (r) => r.fulfill({ json: { sahne: null } }));
  await page.route('**/api/arkon/is-emirleri/*/talimat-medyasi', (r) => r.fulfill({ json: { adimlar: [] } }));
  await page.route('**/api/uretim-emirleri/9904/is-emirleri/*/sartnameler', (r) => r.fulfill({ json: { isEmriId: 0, sartnameler: [] } }));
  await page.route('**/api/stok/teslim-kutusu/is-malzemeleri*', (r) => r.fulfill({ json: { isler: [] } }));
  await page.route('**/api/stok/teslim-kutusu/istasyon-sepetleri*', (r) => r.fulfill({ json: { gelen: { bekleyen: [], yolda: [] }, cikan: [], edilen: [] } }));
}

const bildirimler = (page: Page) => page.locator('.tc-ay1-bp-bildirimler .tc-ay1-bp-bildirim').evaluateAll((l) => l.map((e) => e.getAttribute('aria-label') ?? ''));

test.describe('uyarılar Bildirimler satırında, sol sütun kaymaz (4152)', () => {
  test.use({ hesap: 'ornek.operator1' });

  for (const [en, boy, buyuk] of [[1280, 800, false], [1366, 768, false], [1280, 720, false], [1366, 657, false], [1280, 800, true], [1366, 768, true]] as const) {
    test(`${String(en)}x${String(boy)}${buyuk ? ' %130 yazı' : ''}: numune planı ve talimat eksiği üstte, sol sütun kaydırmasız`, async ({ page, ac }, bilgi) => {
      test.skip(bilgi.project.name !== 'g1280', 'pencere boyu testin kendisinde');
      await page.setViewportSize({ width: en, height: boy });
      if (buyuk) {
        await yazi130(page);
      }
      await kur(page);
      await ac('/uretim-terminali');
      await expect.poll(() => bildirimler(page), { timeout: 15_000 }).toEqual(expect.arrayContaining(['İlk parça · Sırası gelmedi', '1 zorunlu madde eksik']));
      const sahne = page.locator('.tc-ay1-sahne');
      await expect(sahne.locator('.tc-ay1-numune-serit, .tc-ay1-tl-not, .tc-bk-cip')).toHaveCount(0);
      // Rozetler: Bildirimler satırındaki sayı, sıradaki iş ve rota adımı.
      await expect(page.locator('.tc-ay1-bp-isler .tc-ay1-bp-sayi')).toHaveText('3');
      await expect(page.locator('.tc-ay1-bp-rota .tc-ay1-bp-sayi')).toHaveText('4');
      await expect(page.locator('.tc-ay1-bp-bildirimler .tc-ay1-bp-sayi')).toHaveText(/^\d+$/);
      // Rozet satırın adına binmez; ad kesilmez.
      const binen = await page.locator('.tc-ay1-bp-bas').evaluateAll((l) => l.flatMap((bas) => {
        const r = bas.querySelector('.tc-ay1-bp-sayi')?.getBoundingClientRect(), ad = bas.querySelector('b');
        if (!r || !ad) return [];
        const a = ad.getBoundingClientRect();
        return r.right > a.left + 1 || ad.scrollWidth > ad.clientWidth + 1 ? [ad.textContent ?? ''] : [];
      }));
      expect(binen, 'rozet ada biniyor ya da ad kesiliyor').toEqual([]);
      // E: büyük durum şeridi yok; durum ekrandaki işin kartında ve rotadaki adımında; rota başlığı emri yazar; aynı emrin işi "aynı rota".
      await expect(page.locator('.tc-ay1-ds')).toHaveCount(0);
      await expect(page.locator('.tc-ay1-bp-is[data-ekranda] .tc-ay1-kd')).toBeVisible();
      await expect(page.locator('.tc-ay1-bp-adim[data-ekranda] .tc-ay1-kd')).toBeVisible();
      await expect(page.locator('.tc-ay1-bp-rota .tc-ay1-bp-alt')).toContainText('UE-ORN-BLD');
      // Satır kuralı: panelde yatay kayma yok, satır yüksekliği bildirim ve rota noktalarıyla değişmez.
      const tasma = await page.locator('.tc-ay1-bp').evaluate((e) => [...e.querySelectorAll('.tc-ay1-bp-orta, .tc-ay1-bp-oge')].filter((o) => o.scrollWidth > o.clientWidth + 1 && getComputedStyle(o).overflowX !== 'hidden').length);
      expect(tasma, 'üst panelde yatay kayma').toBe(0);
      // Arayüz bakışı 4152-2: satır açıkken (komşular görünür) kartın parçaları (simge, ad, durum, emir) kartından taşmaz; büyük yazıda da.
      // Parça kendi içinde üç noktayla kısalabilir; kartın dışına çıkıp komşu karta binemez.
      for (const satir of ['Sıradaki işler', 'Rota']) {
        await page.getByRole('region', { name: satir, exact: true }).hover();
        const tasan = await page.getByRole('region', { name: satir, exact: true }).evaluate((s) => [...s.querySelectorAll('.tc-ay1-bp-oge:not([data-bos])')].flatMap((o) => {
          const k = o.getBoundingClientRect();
          if (k.width === 0) return [];
          return [...o.querySelectorAll(':scope > button > *, .tc-ay1-bp-is-ust > *, .tc-ay1-bp-is-alt > *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > k.right + 1 || r.left < k.left - 1); })
            .map((e) => `${(o.textContent ?? '').slice(0, 30)} :: ${(e.textContent ?? '').slice(0, 20)}`);
        }));
        expect(tasan, `${satir}: kart yazısı kartından taşıyor`).toEqual([]);
      }
      await page.mouse.move(0, 0);
      const kayma = await page.locator('.tc-ay1-orta.tc-ay1-sutun').evaluate((e) => e.scrollHeight - e.clientHeight);
      expect(kayma, 'sol üretim sütunu kayıyor').toBeLessThanOrEqual(1);
      const klasor = process.env['TMIV2_EKRAN_GORUNTU']?.trim();
      if (klasor) await page.screenshot({ path: `${klasor}/bildirim-${String(en)}x${String(boy)}${buyuk ? '-130' : ''}.png` });
    });
  }

  // 4240 D5: Bildirimler başlığı İş ayrıntısı penceresini Bildirimler sekmesinde açar; bildirimler tabloda, kendi yeri olan "Aç" ile.
  test('uyarılar penceresinde bildirimler görünür', async ({ page, ac }, bilgi) => {
    test.skip(bilgi.project.name !== 'g1280', 'Bildirimler satırı geniş düzendedir; telefon ve tablet düzeni değişmedi');
    await kur(page);
    await ac('/uretim-terminali');
    await expect.poll(() => bildirimler(page), { timeout: 15_000 }).toContain('İlk parça · Sırası gelmedi');
    await page.getByRole('button', { name: 'Bildirimler · bildirim tablosunu aç' }).click();
    const pencere = page.getByRole('dialog', { name: /^İş ayrıntısı · / });
    await expect(pencere.getByRole('tab', { name: /Bildirimler/ })).toHaveAttribute('aria-selected', 'true');
    const tablo = pencere.getByRole('table', { name: 'İşin bildirimleri' });
    await expect(tablo.getByText('İlk parça · Sırası gelmedi')).toBeVisible();
    const talimat = tablo.locator('tr', { hasText: '1 zorunlu madde eksik' });
    await expect(talimat.getByRole('button', { name: /· aç$/ })).toBeVisible();
    const klasor = process.env['TMIV2_EKRAN_GORUNTU']?.trim();
    if (klasor) await page.screenshot({ path: `${klasor}/bilgiler-${bilgi.project.name}.png` });
  });

  // E: sıradaki işe dokununca Rota satırı o işin emrine geçer; başka istasyonda süren adım yüzdesiyle görünür.
  test('seçili işin rotası', async ({ page, ac }, bilgi) => {
    test.skip(bilgi.project.name !== 'g1280', 'Bildirimler satırı geniş düzendedir');
    await kur(page);
    await ac('/uretim-terminali');
    const isler = page.getByRole('region', { name: 'Sıradaki işler' });
    await expect(isler.getByRole('button', { name: /UE-ORN-BLD · ekranda/ })).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.tc-ay1-bp-is[data-ayni-rota]')).toHaveCount(1);
    await isler.getByRole('button', { name: 'Sonraki iş' }).click();
    await isler.hover();
    await isler.getByRole('button', { name: 'UE-ORN-MIL' }).click();
    const rota = page.getByRole('region', { name: 'Rota', exact: true });
    await expect(rota.locator('.tc-ay1-bp-alt')).toContainText('UE-ORN-MIL · ORN mil');
    await expect(rota.locator('[aria-current="step"]')).toContainText('Op 20');
    await rota.hover();
    await expect(rota.getByText(/%55/)).toBeVisible();
    const klasor = process.env['TMIV2_EKRAN_GORUNTU']?.trim();
    if (klasor) await page.screenshot({ path: `${klasor}/secili-rota-${bilgi.project.name}.png` });
  });
});

// 4485: genişte terminalin iletileri (işlem iletisi, Geri al, ret, uyarı) sayım alanının üstünde yüzmez; üstteki Bildirimler satırının
// önünde durur, kapatılınca satırdaki uyarılar görünür. Pencere açıkken gelen ileti pencere kapanınca satırda okunur.
test.describe('iletiler Bildirimler satırında (4485)', () => {
  test.use({ hesap: 'ornek.operator1' });

  test('Başlat penceresinin iletisi satırda, köşede bildirim yok; kapatınca satır uyarıya döner', async ({ page, ac }, bilgi) => {
    test.skip(bilgi.project.name !== 'g1280', 'geniş düzen');
    await kur(page);
    await ac('/uretim-terminali');
    await expect.poll(() => bildirimler(page), { timeout: 15_000 }).toEqual(expect.arrayContaining(['1 zorunlu madde eksik']));
    await page.getByRole('button', { name: /İşi Başlat/ }).first().click();
    await page.keyboard.press('Escape');
    const ileti = page.locator('.tc-ay1-bp-bildirimler .tc-ay1-bp-ileti[data-yer="bu"]');
    await expect(ileti).toContainText('zorunlu talimat');
    await expect(page.locator('.tc-bildirimler .tc-bildirim')).toHaveCount(0);
    // Satır boyu ileti gelince değişmez; ileti sayım alanına binmez.
    const satir = await page.locator('.tc-ay1-bp-bildirimler').boundingBox();
    const sahne = await page.locator('.tc-ay1-sahne').boundingBox();
    expect(satir && sahne && satir.y + satir.height <= sahne.y).toBe(true);
    await ileti.getByRole('button', { name: 'Bildirimi kapat' }).click();
    await expect(page.locator('.tc-ay1-bp-bildirimler .tc-ay1-bp-oge[data-yer="bu"]')).toHaveAttribute('aria-label', '1 zorunlu madde eksik');
  });
});
