import { expect, kontrolKutusu, kontroluOnayla, panelKapali, test, yazi130 } from './ortak.ts';
import type { Page } from '@playwright/test';

// 4696, 4749: bildirim yerleşimi itmez, düğme örtmez. Uyarı ve ret, sayı panelinin alt kenarında (telefonda iş kartının emir satırında) yüzen karttadır; sayı rıhtımdaki Bildirim
// düğmesindedir, tamamı onun açtığı listededir. Bildirim gelip gidince tuşlar, sayaç ve rıhtım yerinden oynamaz (4152: sol sütun kaymaz).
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
  await page.route('**/api/uretim-emirleri/9904*', (r) => r.fulfill({ json: { adimlar: [talimat(1, 'ORN aparatı bağla', 'on_hazirlik')] } }));
  await page.route('**/api/arkon/is-emirleri/*/sahne', (r) => r.fulfill({ json: { sahne: null } }));
  await page.route('**/api/arkon/is-emirleri/*/talimat-medyasi', (r) => r.fulfill({ json: { adimlar: [] } }));
  await page.route('**/api/uretim-emirleri/*/hatali-kayitlari/iptal-adayi*', (r) => r.fulfill({ json: { kayit: null, engel: null, bitis: null } }));
  await page.route('**/api/uretim-emirleri/9904/is-emirleri/*/sartnameler', (r) => r.fulfill({ json: { isEmriId: 0, sartnameler: [] } }));
  await page.route('**/api/stok/teslim-kutusu/is-malzemeleri*', (r) => r.fulfill({ json: { isler: [] } }));
  await page.route('**/api/stok/teslim-kutusu/istasyon-sepetleri*', (r) => r.fulfill({ json: { gelen: { bekleyen: [], yolda: [] }, cikan: [], edilen: [] } }));
}

const kartlar = (page: Page) => page.locator('.tc-ay1-yuzen-kart').evaluateAll((l) => l.map((e) => e.getAttribute('aria-label') ?? ''));
const rihtim = (page: Page) => page.getByRole('navigation', { name: 'Açılır sekmeler' }).getByRole('button', { name: /^Bildirim/ });
// Kartın üstüne gelmemesi ve yerinden oynatmaması gereken parçalar: bütün tuşlar, sayaç, rıhtım ya da telefonun alt çubuğu.
const YERINDE = '.tc-ie-eylemler button, .tc-ie-sayac-ic > *, .tc-ay1-simdi, .tc-ie-bant, .tc-ay1-acilir-sekmeler button, .tc-ay1-alt .tc-ie-eylemler button, .tc-ay1-alt .tc-akis button';
const yerler = (page: Page) => page.locator(YERINDE).evaluateAll((l) => l.filter((e) => !e.closest('.tc-ie-geri')).map((e) => {
  const r = e.getBoundingClientRect();
  // Sekmenin adı bildirim sayısını, sayacınki iyi sayıyı da söyler; yer karşılaştırmasında sayı değil yer ölçülür.
  return `${(e.getAttribute('aria-label') ?? e.className).replace(/, \d+ bildirim$| \d+, sayıyı düzelt$/, '').slice(0, 40)} ${[r.x, r.y, r.width, r.height].map(Math.round).join(' ')}`;
}));
// Sayfadaki görünür her düğme (4749: Teslim al, Teslim et, Etiket ve Çağır da). Büyük iki yüzeyde (telefonda işin adı, sayı düzeltme) alt
// kenar örtülebilir; yazıları açık kalır. 4870: kartın tek yeri üst çubuktur; orada istasyon, makine, kişi, çağrı çipi ve zilin üstüne gelir, Çağır,
// Okut ve hesap açık kalır. Çağır da üst çubuktaysa kart alttaki alanda yer tutar ve hiçbir düğmeyi örtmez. Kayan görünümün alttaki alanın
// altında kalan parçası ekranda değildir: yalnız ekranda görünen parça örtülmüş sayılır.
const tusUstunde = (page: Page) => page.locator('.tc-ay1-yuzen-kart, .tc-bildirimler > .tc-bildirim').evaluateAll((l) => l.flatMap((k) => {
  const a = k.getBoundingClientRect(), cubukta = !!k.closest('.tc-ay1-kabukta');
  const yuzey: Record<string, string> = { 'tc-ie-ad': 'b', 'tc-ie-sayi': 'b' };
  return [...document.querySelectorAll('button, a[href], input, select, textarea')].filter((t) => !t.closest('.tc-ay1-yuzen, .tc-bildirimler'))
    .filter((t) => !cubukta || !t.closest('.tc-ay1-kabukta') || /^Çağır/.test((t.textContent ?? '').trim())).filter((t) => {
    const b = (t.querySelector(yuzey[t.className] ?? ':not(*)') ?? t).getBoundingClientRect();
    const alt = Math.min(b.bottom, t.closest('.tc-ay1-gorunum')?.getBoundingClientRect().bottom ?? Infinity);
    return b.width > 0 && a.left < b.right - 1 && b.left < a.right - 1 && a.top < alt - 1 && b.top < a.bottom - 1;
  }).map((t) => t.getAttribute('aria-label') ?? t.textContent ?? '');
}));

test.describe('uyarılar yüzen kartta, sol sütun kaymaz (4152, 4696)', () => {
  test.use({ hesap: 'ornek.operator1' });

  for (const [en, boy, buyuk] of [[1280, 800, false], [1366, 768, false], [1280, 720, false], [1366, 657, false], [1280, 800, true], [1366, 768, true]] as const) {
    test(`${String(en)}x${String(boy)}${buyuk ? ' %130 yazı' : ''}: hazırlık maddesi Şimdi satırında, numune planı sayıda; sol sütun kaydırmasız`, async ({ page, ac }, bilgi) => {
      test.skip(bilgi.project.name !== 'g1280', 'pencere boyu testin kendisinde');
      await page.setViewportSize({ width: en, height: boy });
      if (buyuk) {
        await yazi130(page);
      }
      await kur(page);
      await ac('/uretim-terminali');
      await expect(page.locator('.tc-ay1-simdi').getByRole('button', { name: 'Yapıldı' })).toBeVisible({ timeout: 15_000 });
      expect(await kartlar(page), 'satırın yazdığı ayrıca kart olmaz').toEqual([]);
      const sahne = page.locator('.tc-ay1-sahne');
      await expect(sahne.locator('.tc-ay1-numune-serit, .tc-ay1-tl-not, .tc-bk-cip')).toHaveCount(0);
      // Sayı bilgiyi de kapsar (numune planı). 4637 F: Sıradaki işler ve Rota satırı yok; sıradaki işin sayısı alttaki sekmede, adımın sırası banttadır.
      await expect(rihtim(page).locator('em')).toHaveText('1');
      await expect(page.getByRole('region', { name: 'Sıradaki işler' })).toHaveCount(0);
      const sekmeler = page.getByRole('navigation', { name: 'Açılır sekmeler' });
      await expect(sekmeler.getByRole('button', { name: /^Sıradaki/ }).locator('em')).toHaveText('3');
      await expect(page.locator('.tc-ie-bant')).toContainText(/adım \d\/4/);
      const tasma = await page.locator('.tc-ie-bant').evaluate((e) => e.scrollWidth - e.clientWidth);
      expect(tasma, 'iş kartında yatay kayma').toBeLessThanOrEqual(1);
      await page.mouse.move(0, 0);
      const kayma = await page.locator('.tc-ie-sol').evaluate((e) => e.scrollHeight - e.clientHeight);
      expect(kayma, 'sol üretim sütunu kayıyor').toBeLessThanOrEqual(1);
      const klasor = process.env['TMIV2_EKRAN_GORUNTU']?.trim();
      if (klasor) await page.screenshot({ path: `${klasor}/bildirim-${String(en)}x${String(boy)}${buyuk ? '-130' : ''}.png` });
    });
  }

  // 4240 D5: rıhtımdaki Bildirim İş ayrıntısı penceresini Bildirimler sekmesinde açar; bildirimler tek satırda, kendi yeri olan "Aç" ile.
  test('uyarılar penceresinde bildirimler görünür', async ({ page, ac }, bilgi) => {
    test.skip(bilgi.project.name !== 'g1280', 'rıhtım geniş düzendedir');
    await kur(page);
    await panelKapali(page);
    await ac('/uretim-terminali');
    await expect(rihtim(page).locator('em')).toHaveText('1', { timeout: 15_000 });
    await rihtim(page).click();
    const pencere = page.getByRole('dialog', { name: /^İş ayrıntısı · / });
    await expect(pencere.getByRole('tab', { name: /Bildirimler/ })).toHaveAttribute('aria-selected', 'true');
    const tablo = pencere.getByRole('list', { name: 'İşin bildirimleri' });
    await expect(tablo.getByText('İlk parça · Sırası gelmedi')).toBeVisible();
    await expect(tablo.getByText('1 zorunlu madde eksik'), 'Şimdi satırındaki madde listede yinelenmez').toHaveCount(0);
    const klasor = process.env['TMIV2_EKRAN_GORUNTU']?.trim();
    if (klasor) await page.screenshot({ path: `${klasor}/bilgiler-${bilgi.project.name}.png` });
  });

  // E (4637 F): üst panelde rota satırı yok; Rota penceresinde başka iş seçilince onun emrinin adımları, başka istasyonda süren adım durumuyla (4646: tüp gösterilince İlerleme sütunu yoktur).
  test('seçili işin rotası', async ({ page, ac }, bilgi) => {
    test.skip(bilgi.project.name !== 'g1280', 'rıhtım geniş düzendedir');
    await kur(page);
    await panelKapali(page);
    await ac('/uretim-terminali');
    await page.getByRole('navigation', { name: 'Açılır sekmeler' }).getByRole('button', { name: /^Rota/ }).click({ timeout: 15_000 });
    const pencere = page.getByRole('dialog', { name: /^İş ayrıntısı · / });
    await expect(pencere.getByRole('tab', { name: /Rota/ })).toHaveAttribute('aria-selected', 'true');
    const secici = pencere.getByRole('combobox', { name: 'Rotası gösterilen iş' });
    const secenekler = await secici.locator('option').allTextContents();
    await secici.selectOption({ label: secenekler.find((o) => o.includes('UE-ORN-MIL'))! });
    await expect(pencere.locator('tr', { hasText: 'Testere kesim' })).toContainText('Başlayabilir');
    await expect(pencere.locator('tr', { hasText: 'Testere kesim' })).not.toContainText('%55');
    const klasor = process.env['TMIV2_EKRAN_GORUNTU']?.trim();
    if (klasor) await page.screenshot({ path: `${klasor}/secili-rota-${bilgi.project.name}.png` });
  });
});

// 4696: bildirim gelince, kapanınca ve Geri al çıkınca hiçbir tuş yerinden oynamaz; kart hiçbir tuşun üstüne gelmez.
test.describe('bildirim yerleşimi oynatmaz (4696)', () => {
  test.use({ hesap: 'ornek.operator1' });
  const RET = 'ORN hedef aşılıyor; adedi düzeltip yeniden girin.';
  const calisan = async (page: Page, reddet: boolean): Promise<void> => {
    await kur(page);
    // Ayrı kimlik: işin durumu sunucuya yazılır, öteki testlerin bekleyen işine karışmasın. Numune planı yok, talimat tamam: açılışta kart çıkmaz.
    const id = `ekran-yuzen-${String(Date.now())}-${String(test.info().workerIndex)}`;
    await page.route('**/api/uretim-emirleri/9904*', (r) => r.fulfill({ json: { adimlar: [] } }));
    await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [{ kimlik: id, surum: 1, govde: { ...paket, id, plan: [] } }] } }));
    await page.route(/\/api\/arkon\/belgeler\/results(\?.*)?$/, (r) => (r.request().method() === 'GET' ? r.fulfill({ json: { belgeler: [{ kimlik: id, surum: 1,
      govde: { id, no: paket.no, state: 'running', good: 4, scrap: 0, meas: {}, pins: [], at: Date.now() - 60_000 } }] } }) : r.fulfill({ json: { surum: 2 } })));
    await page.route('**/api/arkon/kayitlar/counts/ekle', async (r) => {
      const satirlar = ((r.request().postDataJSON() as { satirlar?: { cid: string }[] } | null)?.satirlar ?? []);
      await r.fulfill({ json: reddet ? { eklenen: 0, reddedilen: satirlar.map((x) => ({ cid: x.cid, ileti: RET })) } : { eklenen: satirlar.length } });
    });
  };
  const goruntu = async (page: Page, ad: string): Promise<void> => {
    const klasor = process.env['TMIV2_EKRAN_GORUNTU']?.trim();
    if (klasor) await page.screenshot({ path: `${klasor}/${ad}.png` });
  };

  for (const [en, boy, buyuk] of [[0, 0, false], [0, 0, true], [1024, 768, false], [1451, 850, false], [1920, 1080, false]] as const) {
    const ad = `${en ? `${String(en)}x${String(boy)}` : 'proje boyu'}${buyuk ? ' %130 yazı' : ''}`;
    test(`${ad}: reddedilen sayımın kartı tuşları oynatmaz, kapatılana kadar durur`, async ({ page, ac }, bilgi) => {
      test.skip(en !== 0 && bilgi.project.name !== 'g1280', 'pencere boyu testin kendisinde');
      if (en) await page.setViewportSize({ width: en, height: boy });
      if (buyuk) await yazi130(page);
      await calisan(page, true);
      await ac('/uretim-terminali');
      const arti = page.getByRole('button', { name: /İyi \+1/ }).first();
      await expect(arti).toBeEnabled({ timeout: 15_000 });
      await page.waitForTimeout(500);
      const once = await yerler(page);
      expect(once.length).toBeGreaterThan(5);
      await arti.click();
      const kart = page.locator('.tc-ay1-yuzen-kart', { hasText: RET });
      await expect(kart).toBeVisible();
      expect(await yerler(page), 'bildirim gelince').toEqual(once);
      expect(await tusUstunde(page), 'kart tuşun üstünde').toEqual([]);
      const tasan = await kart.evaluate((e) => { const r = e.getBoundingClientRect(); return r.left < 0 || r.right > document.documentElement.clientWidth || r.bottom > window.innerHeight; });
      expect(tasan, 'kart ekrandan taşıyor').toBe(false);
      await expect(page.locator('.tc-bildirimler .tc-bildirim')).toHaveCount(0);
      await goruntu(page, `yuzen-${bilgi.project.name}-${String(en)}${buyuk ? '-130' : ''}`);
      await page.waitForTimeout(8_500);
      await expect(kart, 'engel kendiliğinden kapanmaz').toBeVisible();
      await kart.getByRole('button', { name: 'Bildirimi kapat' }).click();
      await expect(kart).toHaveCount(0);
      expect(await yerler(page), 'kapatılınca').toEqual(once);
    });
  }

  // 4749: üst çubuktaki Okut kabuğundur; hatası köşede kalınca İşi Başlat, Hazırlık ve Bitir'i örtüyordu.
  for (const buyuk of [false, true]) {
    test(`Okut penceresinin reddi pencere açıkken üstte, kapanınca terminalin kartında; düğme örtülmez, yinelenen ret yığılmaz${buyuk ? ' (yazı %130)' : ''}`, async ({ page, ac }, bilgi) => {
      if (buyuk) await yazi130(page);
      await calisan(page, true);
      const KENDI = 'ORN kendi gönderdiğiniz teslimi alamazsınız; karşı taraf alır.';
      const yer = { konumId: 63, kod: 'ORN-TORNA-1', ad: 'Örnek Torna 1', istasyonId: 1 };
      const teslim = {
        id: 1204, no: 'TS-001204', malzemeId: 901, malzemeAd: 'ORN çubuk', miktar: '3', partiId: 40, statuId: 9010, kaliteDurumu: 'serbest', kaynak: { ...yer, konumId: 61, kod: 'ORN-FREZE-2', istasyonId: 4 }, hedef: yer,
        uretimEmriId: 9904, istekId: null, aciklama: null, durum: 'yolda', alinan: null, redNedeni: null, gonderenAd: 'Örnek Operatör', kapatanAd: null, aliciAd: null, gonderim: '2026-12-22T10:12:00+03:00', kapanis: null, surum: 1,
      };
      await page.route('**/api/stok/teslim-kutusu/kod-coz?**', (r) => r.fulfill({ json: {
        tur: 'malzeme', malzeme: { id: 901, kod: 'HM-ORN-00901', ad: 'ORN çubuk', birim: 'adet', tur: 'hammadde' }, parti: { id: 40, etiket: 'LT-000040', uretimEmriId: null },
        yerler: [], digerIstasyonlar: [], refakat: null, gelenler: [teslim], kartSatirlari: [],
      } }));
      let ret = 0;
      await page.route('**/api/stok/teslimler/1204/teslim-al', (r) => { ret++; return r.fulfill({ status: 409, json: { kod: 'CAKISMA', mesaj: KENDI } }); });
      await ac('/uretim-terminali');
      await expect(page.getByRole('button', { name: /İyi \+1/ }).first()).toBeEnabled({ timeout: 15_000 });
      await page.waitForTimeout(500);
      const once = await yerler(page);
      await page.getByRole('button', { name: /^Okut(, \d+ gelen teslim)?$/ }).filter({ visible: true }).first().click();
      const panel = page.getByRole('dialog', { name: 'Okut' });
      const alan = panel.getByRole('textbox', { name: /Kod/ }).first();
      await alan.fill('LOT:ORN-4749');
      await alan.press('Enter');
      const al = panel.getByRole('button', { name: /^Teslim al/ }).filter({ visible: true }).first();
      const kart = page.locator('.tc-ay1-yuzen-kart', { hasText: KENDI });
      await al.click();
      for (const n of [1, 2]) {
        await kontroluOnayla(page);
        await expect.poll(() => ret).toBe(n);
        await expect(kart).toHaveCount(1);
      }
      // Pencere açıkken kart perdenin ardında kalmaz: ortasındaki öğe kendisidir.
      expect(await kart.evaluate((e) => { const k = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(k.x + k.width / 2, k.y + k.height / 2)); }), 'kart pencerenin üstünde').toBe(true);
      await goruntu(page, `okut-ret-acik-${bilgi.project.name}${buyuk ? '-130' : ''}`);
      await expect(kontrolKutusu(page).getByRole('alert')).toHaveText(KENDI);
      await kontrolKutusu(page).locator('.tc-pencere-alt').getByRole('button', { name: 'Kapat' }).click();
      await panel.getByRole('button', { name: 'Kapat' }).first().click();
      await expect(panel).toHaveCount(0);
      await expect(kart).toHaveCount(1);
      await expect(kart).toBeInViewport({ ratio: 1 });
      expect(await tusUstunde(page), 'bildirim düğmenin üstünde').toEqual([]);
      expect(await yerler(page), 'ret gelince').toEqual(once);
      await expect(page.locator('.tc-bildirimler > .tc-bildirim'), 'köşede bildirim').toHaveCount(0);
      await goruntu(page, `okut-ret-kapali-${bilgi.project.name}${buyuk ? '-130' : ''}`);
      await kart.getByRole('button', { name: 'Bildirimi kapat' }).click();
      await expect(kart).toHaveCount(0);
    });
  }

  // 4870 C11: Çağır üst çubuktayken kart alttaki alanda yer tutar; hiçbir düğmenin (üst çubuk dahil) ve ölçü kutusunun üstüne gelmez.
  for (const buyuk of [false, true]) test(`İşim dışındaki görünümlerde ret kartı düğme ve ölçü kutusu örtmez${buyuk ? ' (yazı %130)' : ''}`, async ({ page, ac }, bilgi) => {
    test.skip(bilgi.project.name === 'g1280', 'sekmeler yalnız dar düzende');
    if (buyuk) await yazi130(page);
    await calisan(page, true);
    await ac('/uretim-terminali');
    const arti = page.getByRole('button', { name: /İyi \+1/ }).first();
    await expect(arti).toBeEnabled({ timeout: 15_000 });
    await arti.click();
    const kart = page.locator('.tc-ay1-yuzen-kart', { hasText: RET });
    await expect(kart).toBeVisible();
    for (const ad of ['Resim ve ölçü', 'Sıradaki']) {
      await page.getByRole('navigation', { name: 'Terminal görünümleri' }).getByRole('button', { name: new RegExp(`^${ad}`) }).click();
      await expect(kart).toBeInViewport({ ratio: 1 });
      expect(await tusUstunde(page), ad).toEqual([]);
      await expect(page.getByRole('button', { name: 'Çağır' }).filter({ visible: true }).first(), ad).toBeVisible();
    }
  });

  test('Geri al çıkınca ve kalkınca tuşlar yerinde; Geri al hiçbir tuşa binmez', async ({ page, ac }, bilgi) => {
    test.skip(bilgi.project.name !== 'g1280', 'pencere boyu testin kendisinde');
    await calisan(page, false);
    await ac('/uretim-terminali');
    const arti = page.getByRole('button', { name: /İyi \+1/ }).first();
    await expect(arti).toBeEnabled({ timeout: 15_000 });
    await page.waitForTimeout(500);
    const once = await yerler(page);
    await arti.click();
    const geriAl = page.locator('.tc-ie-geri');
    await expect(geriAl).toBeVisible();
    expect(await yerler(page)).toEqual(once);
    await expect(rihtim(page).locator('em'), 'kendi sayımı bildirim sayılmaz').toHaveCount(0);
    const binen = await geriAl.evaluate((g) => {
      const a = g.getBoundingClientRect();
      return [...document.querySelectorAll('.tc-ie-eylemler button')].filter((t) => !g.contains(t)).filter((t) => { const b = t.getBoundingClientRect(); return a.top < b.bottom - 1 && b.top < a.bottom - 1; }).map((t) => t.textContent);
    });
    expect(binen).toEqual([]);
    await goruntu(page, 'geri-al-1280');
    await expect(geriAl).toHaveCount(0, { timeout: 8_000 });
    expect(await yerler(page)).toEqual(once);
  });
});

// 4749: kalite istasyonunda da kart üst çubuktadır; Kabul, Red ve sayım alanlarının üstüne gelmez.
test.describe('kalite istasyonunda bildirim (4749)', () => {
  test.use({ hesap: 'ornek.kalite' });
  test('başlatma reddi hiçbir düğmeyi, genişte karar formunu da örtmez', async ({ page, ac }, bilgi) => {
    const id = `ekran-4749-${bilgi.testId}-${String(process.pid)}`;
    const RET = 'ORN iş başlatılamadı; makine dolu.';
    await page.addInitScript(() => { localStorage.setItem('arkon:station', JSON.stringify('ORN-KONTROL')); });
    await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [{ kimlik: id, surum: 1,
      govde: { ...paket, id, no: 'UE-ORN-4749', op: 'Op 30 · Son kontrol', machine: 'ORN-KONTROL', mc: '', plan: [], tmi: undefined } }] } }));
    await page.route('**/api/arkon/kayitlar/events/ekle', (r) => {
      const satirlar = ((r.request().postDataJSON() as { satirlar?: { cid: string }[] } | null)?.satirlar ?? []);
      return r.fulfill({ json: { eklenen: 0, reddedilen: satirlar.map((x) => ({ cid: x.cid, ileti: RET })) } });
    });
    await ac('/uretim-terminali');
    await page.getByRole('button', { name: /İşi Başlat/ }).first().click({ timeout: 15_000 });
    const kart = page.locator('.tc-ay1-yuzen-kart', { hasText: RET });
    await expect(kart).toBeInViewport({ ratio: 1 });
    expect(await tusUstunde(page), 'kart düğmenin üstünde').toEqual([]);
    // Genişte sol alan kayan karar formudur (Kabul, Red, giriş alanları); kart ona hiç binmez. Telefonda ve dik tablette sayfa kayar, altta kalan
    // alan kaydırınca açılır.
    if (bilgi.project.name === 'g1280') {
      const [k, sol] = await Promise.all([kart.boundingBox(), page.locator('.tc-ay1-f-sol').boundingBox()]);
      if (!k || !sol) throw new Error('kart ya da sol alan ölçülemedi');
      expect(k.y + k.height, 'kart karar formunun üstünde').toBeLessThanOrEqual(sol.y);
    }
    const klasor = process.env['TMIV2_EKRAN_GORUNTU']?.trim();
    if (klasor) await page.screenshot({ path: `${klasor}/kalite-ret-${bilgi.project.name}.png` });
  });
});
