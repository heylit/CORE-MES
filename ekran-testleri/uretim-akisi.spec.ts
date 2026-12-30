import { readFileSync } from 'node:fs';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './ortak.ts';
import { emirSec, formuKaydet, uretimAlani, uretimFormu, uretimFormuAc, uretimFormuDoldur, type FormGirisi } from './uretim-ekle-formu.ts';

// 4218 dilim 1 + 4219 D4: Üretim emirleri > Kayıtlar. Uç sahte cevapla denenir (sıralama ve süzme sunucu testinde);
// ekran kuralları: reddedilen satır "Reddedildi · sahip <sistem>" etiketini taşır, "Yalnız sorunlu" sunucuya sorunlu=1 gönderir,
// sorunlu aşama çipi sorunlu sayısını gösterir, satır seçilince yan pencere açılır, sayfa taşmaz.
test.use({ hesap: 'ornek.yonetici' });

const sayfaTasmaz = async (page: Page): Promise<void> => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'sayfa yatay taşmaz').toBeLessThanOrEqual(0);
};
const BOS = { emir: null, parca: null, adim: null, makine: null, istasyon: null, ureten: null, baslangic: null, bitis: null, sureDk: null, saglam: null, hurda: null, kaynak: null, sahip: null, neden: null,
  giren: null, nereden: null, cikan: null, nereye: null };
const SATIRLAR = [
  { ...BOS, id: 'r1', zaman: '2026-12-05T08:10:00Z', asama: 'uretim', islem: 'SmartES kaydı', kaynak: 'smartes', sonuc: 'reddedildi', sahip: 'smartes',
    emir: { id: 7, no: 'ORN-UE-7' }, neden: 'ORN bu emir SmartES üretimidir', makine: { id: 1, ad: 'ORN-TZG-1' } },
  { ...BOS, id: 'k2', zaman: '2026-12-05T07:40:00Z', asama: 'uretim', islem: 'Çalışma', sonuc: 'yazildi', emir: { id: 7, no: 'ORN-UE-7' },
    parca: { no: 'ORN-PRC-1', ad: 'ORN Flanş' }, adim: { id: 3, opNo: 20, ad: 'ORN Tornalama' }, ureten: { id: 2, ad: 'ORN Operatör' },
    baslangic: '2026-12-05T06:40:00Z', bitis: '2026-12-05T07:40:00Z', sureDk: 60, saglam: 12, hurda: 1 },
  { ...BOS, id: 'r3', zaman: '2026-12-05T07:00:00Z', asama: 'kapanis', islem: 'Emri kapatma', kaynak: 'elle', sonuc: 'reddedildi', neden: 'ORN kayıt bulunamadı' },
];
const say = (toplam: number, sorunlu: number) => ({ toplam, sorunlu });
const cevap = (satirlar: typeof SATIRLAR) => ({
  satirlar, sayfa: 1, sayfaBoyu: 50, toplam: satirlar.length,
  asamalar: { emir: say(0, 0), hazirlik: say(0, 0), gonderim: say(0, 0), malzeme: say(0, 0), uretim: say(2, 1), kalite: say(0, 0), fason: say(0, 0), stok: say(0, 0), kapanis: say(1, 1) },
});

// 5658: zaman, kaynak, aşama ve "Yalnız sorunlu" her genişlikte "Filtre" panelindedir.
async function suzgeclerAc(page: Page): Promise<Locator> {
  await page.getByRole('button', { name: /^Filtre( \(\d+\))?$/ }).click();
  return page.getByRole('group', { name: 'Filtre', exact: true });
}
const suzgeclerKapat = (page: Page): Promise<void> => page.getByRole('group', { name: 'Filtre', exact: true }).getByRole('button', { name: 'Kapat' }).click();
async function csvIste(page: Page): Promise<void> {
  await page.locator('summary[aria-label="Tablo seçenekleri"]').click();
  await page.getByRole('button', { name: 'CSV dışa aktar' }).click();
}

test('Kayıtlar: ret etiketi sahibi gösterir, yalnız sorunlu sunucuya gider, satır yan pencerede açılır; sayfa taşmaz', async ({ page, ac }) => {
  const istekler: URLSearchParams[] = [];
  await page.route('**/api/akis/uretim-akisi?*', (r) => {
    const q = new URL(r.request().url()).searchParams;
    istekler.push(q);
    return r.fulfill({ json: cevap(q.get('sorunlu') === '1' ? SATIRLAR.filter((s) => s.sonuc === 'reddedildi') : SATIRLAR) });
  });
  await ac('/uretim-emirleri/kayitlar');

  const tablo = page.getByRole('table', { name: 'Üretim kayıtları' });
  // Sahip Sonuç sütunundadır (telefonda kartın köşesi). Geniş ekranda kısa rozet Hareket sütununda da durur.
  const gorunen = (metin: string) => tablo.getByText(metin, { exact: true }).filter({ visible: true });
  const telefon = page.viewportSize()!.width < 768;
  await expect(gorunen('Reddedildi · sahip SmartES')).toHaveCount(1);
  await expect(gorunen('Reddedildi')).toHaveCount(telefon ? 1 : 3);
  // Sorunlu kayıt sayısı panel açılmadan görünür.
  await expect(page.getByRole('button', { name: 'Sorunlu 2' })).toBeVisible();
  // Sonuç kaydırmadan görünür (geniş ekranda Hareket sütunu, telefonda kartın rozeti).
  const rozet = gorunen(telefon ? 'Reddedildi · sahip SmartES' : 'Reddedildi').first();
  const kap = await page.locator('.tc-tablo-kap').first().boundingBox();
  const kutu = await rozet.boundingBox();
  expect((kutu?.x ?? 0) + (kutu?.width ?? 0), 'sonuç görünür alanda').toBeLessThanOrEqual((kap?.x ?? 0) + (kap?.width ?? 0));
  await sayfaTasmaz(page);
  await page.screenshot({ path: test.info().outputPath('uretim-akisi.png'), fullPage: true });

  const panel = await suzgeclerAc(page);
  await expect(panel.getByRole('button', { name: 'Üretim 2, 1 sorunlu' })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Kapanış 1, 1 sorunlu' })).toBeVisible();
  await page.getByLabel('Yalnız sorunlu (2)').check();
  await suzgeclerKapat(page);
  await expect.poll(() => istekler.at(-1)?.get('sorunlu')).toBe('1');
  await expect(tablo.getByText('Çalışma')).toHaveCount(0);

  await gorunen('Reddedildi · sahip SmartES').first().click();
  const yan = page.getByRole('dialog', { name: /SmartES kaydı · ORN-UE-7/ });
  await expect(yan).toBeVisible();
  await expect(yan.getByText('ORN bu emir SmartES üretimidir')).toBeVisible();
  await expect(yan.getByRole('link', { name: 'Emri aç' })).toHaveAttribute('href', '/uretim-emirleri/7?sekme=kayitlar');
  await sayfaTasmaz(page);
  await page.screenshot({ path: test.info().outputPath('uretim-akisi-yan.png'), fullPage: true });

  // Büyük yazıda (360 px'te %130) sahip bilgisi kırpılmaz, "Sorunlu" düğmesi ekranda kalır.
  await page.getByRole('button', { name: 'Kapat' }).click();
  await suzgeclerAc(page);
  await page.getByLabel('Yalnız sorunlu (2)').uncheck();
  await suzgeclerKapat(page);
  // 277 px = 360 px'te %130 yazı (dar-tasma.spec.ts ile aynı ölçü).
  const ilk = page.viewportSize()!;
  if (ilk.width === 360) await page.setViewportSize({ width: 277, height: ilk.height });
  for (const metin of ['Reddedildi · sahip SmartES', 'Reddedildi']) {
    const r = gorunen(metin).first();
    expect(await r.evaluate((e) => {
      const kap = e.closest('td') ?? e.parentElement!;
      return Math.max(e.scrollWidth - e.clientWidth, e.getBoundingClientRect().right - kap.getBoundingClientRect().right);
    }), `${metin} kırpılmaz`).toBeLessThanOrEqual(0);
  }
  const genislik = page.viewportSize()!.width;
  const cip = await page.getByRole('button', { name: 'Sorunlu 2' }).boundingBox();
  expect((cip?.x ?? 0) + (cip?.width ?? 0), 'sorunlu düğmesi ekranda').toBeLessThanOrEqual(genislik);
  await sayfaTasmaz(page);
});

// 4248 E2: aynı tablonun iki görünümü. "Emre göre" emir > operasyon başlıklarıyla gruplar; emirde Biten = son operasyonun sağlamı,
// reddedilen satırın adedi toplanmaz; seçim sayfa yenilenince kalır; sayfa taşmaz.
// 4275: Başlangıç ve Bitiş isteğe bağlı: boş gider (null, giriş bugüne yazılır), yalnız tarih gün olarak gider; okunamayan işaretlenir.
test('Üretim ekle: saatsiz ve yalnız tarihli giriş; boş zaman null, tarih gün olarak gider; tarihsiz saat bugündür', async ({ page, ac }) => {
  await page.clock.setSystemTime(new Date('2026-12-06T15:00:00+03:00'));
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap(SATIRLAR) }));
  await page.route('**/api/adimli-emirler/elle-hareket/secenekler', (r) => r.fulfill({ json: SECENEKLER }));
  const govdeler: unknown[] = [];
  await page.route('**/api/adimli-emirler/7/elle-hareket', (r) => { govdeler.push(r.request().postDataJSON()); return r.fulfill({ json: { hareketId: 1, uyari: null } }); });
  await ac('/uretim-emirleri/kayitlar');
  const gir = async (z: Pick<FormGirisi, 'baslangic' | 'bitis'>, n: number) => {
    await uretimFormuAc(page);
    await uretimFormuDoldur(page, { ...UE7, saglam: '40', ureten: 'ORN Operatör', ...z });
    await formuKaydet(page);
    await expect.poll(() => govdeler.length).toBe(n);
    await expect(uretimFormu(page)).toHaveCount(0);
  };
  await gir({}, 1);
  await gir({ bitis: ['2026-12-05', ''] }, 2);
  await gir({ bitis: ['', '09:30'] }, 3);
  const ortak = { isEmriId: 31, saglam: 40, hurda: 0, hurdaNedeniId: null, operatorId: 2, makineId: null, not: null };
  expect(govdeler).toEqual([
    { ...ortak, baslangic: null, bitis: null }, { ...ortak, baslangic: null, bitis: '2026-12-05' }, { ...ortak, baslangic: null, bitis: '2026-12-06T06:30:00.000Z' },
  ]);
  // Ters aralık yazılmaz; ileti alanın altındadır.
  const form = await uretimFormuAc(page);
  await uretimFormuDoldur(page, { ...UE7, saglam: '40', ureten: 'ORN Operatör', baslangic: ['2026-12-05', '10:00'], bitis: ['2026-12-05', '09:00'] });
  await formuKaydet(page);
  await expect(form.getByRole('button', { name: 'Kaydet', exact: true }), 'hatalı alan eksik sayılmaz').toBeVisible();
  await expect(form.locator('[aria-invalid="true"]')).toHaveCount(1);
  await expect(form.getByLabel('Bitiş tarihi')).toBeFocused();
  expect(govdeler).toHaveLength(3);
});

test('Kayıtlar 4276: saatsiz elle sayım yalnız tarihle; başlangıç ayrıntıda adımın başlama anı', async ({ page, ac }) => {
  const satirlar = [
    { ...BOS, id: 's8', zaman: '2026-12-05T20:59:59.999Z', asama: 'uretim', islem: 'Sağlam sayım', sonuc: 'yazildi', kaynak: 'elle', saatsiz: true,
      emir: { id: 7, no: 'ORN-UE-7' }, adim: { id: 3, opNo: 20, ad: 'ORN Tornalama' }, baslangic: '2026-12-04T05:15:00Z', saglam: 60 },
    { ...BOS, id: 's9', zaman: '2026-12-05T09:00:00Z', asama: 'uretim', islem: 'Sağlam sayım', sonuc: 'yazildi', kaynak: 'terminal',
      emir: { id: 7, no: 'ORN-UE-7' }, adim: { id: 3, opNo: 20, ad: 'ORN Tornalama' }, baslangic: '2026-12-04T05:15:00Z', saglam: 40 },
  ];
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap(satirlar as unknown as typeof SATIRLAR) }));
  await page.route('**/api/akis/uretim-akisi/csv?*', (r) => r.fulfill({ json: { satirlar } }));
  await ac('/uretim-emirleri/kayitlar');
  const tablo = page.getByRole('table', { name: 'Üretim kayıtları' });
  const saatsiz = tablo.getByRole('row').filter({ hasText: '60' });
  await expect(saatsiz).toContainText('5 Ara 2026');
  await expect(saatsiz).not.toContainText('23:59');
  const suren = tablo.getByRole('row').filter({ hasText: '40' });
  await expect(suren).toContainText('5 Ara 2026 12:00');
  // CSV ve ayrıntı da saatsiz satırı yalnız tarihle verir.
  const [indirme] = await Promise.all([page.waitForEvent('download'), csvIste(page)]);
  const csv = readFileSync(await indirme.path(), 'utf8').split(/\r?\n/);
  expect(csv.find((l) => l.includes('"Elle"'))).toMatch(/^"5 Ara 2026";/);
  expect(csv.find((l) => l.includes('"Terminal"'))).toMatch(/^"5 Ara 2026 12:00";/);
  await saatsiz.getByText('Sağlam sayım').first().click();
  const yan = page.getByRole('dialog');
  await expect(yan).toContainText('5 Ara 2026');
  await expect(yan).toContainText('4 Ara 2026 08:15');
  await expect(yan).not.toContainText('23:59');
});

// 4276-2: Zaman "Tümü" ve "Tarih aralığı" (iki tarih, tesis günü, iki uç dahil); hatalı aralık istenmez; sayım sınırı notu.
test('Kayıtlar 4276: Tümü ve tarih aralığı sunucuya gider, ters aralık istenmez; sayım sınırında not', async ({ page, ac }) => {
  const istekler: URLSearchParams[] = [];
  await page.route('**/api/akis/uretim-akisi?*', (r) => {
    const q = new URL(r.request().url()).searchParams;
    istekler.push(q);
    const c = cevap(SATIRLAR);
    return r.fulfill({ json: q.get('aralik') === 'tumu' ? { ...c, toplam: 10000, toplamSinirli: true } : c });
  });
  await ac('/uretim-emirleri/kayitlar');
  const tablo = page.getByRole('table', { name: 'Üretim kayıtları' });
  await expect(tablo.getByText('Çalışma')).toBeVisible();
  const suz = await suzgeclerAc(page);
  const zaman = suz.getByLabel('Zaman', { exact: true });
  const not = page.getByText(/sayım burada durdu/);
  // Sayfa bütün zamanla açılır.
  await expect(zaman).toHaveValue('tumu');
  expect(istekler[0]?.get('aralik')).toBe('tumu');
  expect(istekler.at(-1)?.has('bas')).toBe(false);
  await expect(not).toBeVisible();
  await expect(not).toContainText('En az 10.000 kayıt');

  await zaman.selectOption('ozel');
  const bas = suz.getByLabel('Başlangıç', { exact: true });
  const bit = suz.getByLabel('Bitiş', { exact: true });
  await expect(bas).toBeVisible();
  await expect.poll(() => istekler.at(-1)?.get('aralik')).toBe('ozel');
  expect(istekler.at(-1)?.get('bas')).toBe(istekler.at(-1)?.get('bit'));
  await bas.fill('2026-12-03');
  // Hata yazısı çıkınca komşu alanlar yerinde kalır, yazı başka alanın üstüne binmez (Arayüz 4276-2 biçim 1).
  const kutular = () => suz.locator(':scope > *').evaluateAll((l) => l.map((e) => { const r = e.getBoundingClientRect(); return [r.x, r.y]; }));
  const once = await kutular();
  await bit.fill('2026-12-01');
  const hata = page.getByText('Bitiş başlangıçtan önce olamaz');
  await expect(hata).toBeVisible();
  expect(await kutular(), 'komşu alanlar kaymaz').toEqual(once);
  await expect(page.getByRole('status').filter({ hasText: 'Yükleniyor' }), 'istek gitmezken yükleniyor denmez').toHaveCount(0);
  const h = (await hata.boundingBox())!;
  const ust = await suz.locator(':scope > *').evaluateAll((l, hb) => l.filter((e) => !e.contains(document.querySelector('.tc-alan-alt'))).some((e) => {
    const r = e.getBoundingClientRect();
    return r.x < hb.x + hb.width && hb.x < r.right && r.y < hb.y + hb.height && hb.y < r.bottom;
  }), h);
  expect(ust, 'hata yazısı komşu alanın üstüne binmez').toBe(false);
  const altSinir = (await suz.boundingBox())!;
  expect(h.y + h.height, 'hata yazısı süzgeç alanının içinde').toBeLessThanOrEqual(altSinir.y + altSinir.height + 1);
  const sayi = istekler.length;
  await bit.fill('2026-12-05');
  await expect.poll(() => istekler.at(-1)?.get('bit')).toBe('2026-12-05');
  expect(istekler.slice(sayi).every((q) => (q.get('bit') ?? '') >= (q.get('bas') ?? '')), 'ters aralık istenmez').toBe(true);
  expect(istekler.some((q) => q.get('bas') === '2026-12-03' && q.get('bit') === '2026-12-01'), 'ters aralık istenmez').toBe(false);
  await expect(page.getByText('Bitiş başlangıçtan önce olamaz')).toHaveCount(0);
  await expect(not).toHaveCount(0);
  await sayfaTasmaz(page);
});

// 4276-3: tablo içi arama ve sütun süzgeci sunucuya gider (kısa beklemeyle); süzgeç yalnız sunucunun süzdüğü sütunlarda;
// CSV bütün eşleşen satırları sunucudan alır (sayfadakiler değil), Sağlam sayıyla; çok kayıtta sunucunun iletisi görünür.
test('Kayıtlar 4276-3: arama ve sütun süzgeci sunucuya gider; CSV bütün eşleşenler, 413 iletisi', async ({ page, ac }) => {
  const istekler: URLSearchParams[] = [];
  await page.route('**/api/akis/uretim-akisi?*', (r) => { istekler.push(new URL(r.request().url()).searchParams); return r.fulfill({ json: cevap(SATIRLAR) }); });
  const csvIstekleri: URLSearchParams[] = [];
  let csvCok = false;
  // Elle sayımın Sağlam hücresinde Düzelt düğmesi de durur: CSV yine yalnız sayıyı yazar.
  const tumu = [...SATIRLAR, { ...SATIRLAR[1]!, id: 'k9', zaman: '2026-12-01T07:40:00Z', saglam: 77 }, SAYIM as unknown as (typeof SATIRLAR)[number]];
  await page.route('**/api/akis/uretim-akisi/csv?*', (r) => {
    csvIstekleri.push(new URL(r.request().url()).searchParams);
    return csvCok ? r.fulfill({ status: 413, json: { kod: 'COK_BUYUK', mesaj: 'ORN çok kayıt; aralığı ya da süzgeci daraltın.' } }) : r.fulfill({ json: { satirlar: tumu } });
  });
  await ac('/uretim-emirleri/kayitlar');
  const tablo = page.getByRole('table', { name: 'Üretim kayıtları' });
  await expect(tablo.getByText('Çalışma')).toBeVisible();

  await page.getByRole('searchbox', { name: 'Kayıtlarda ara' }).fill('ORN-UE');
  await expect.poll(() => istekler.at(-1)?.get('ara')).toBe('ORN-UE');
  expect(istekler.filter((q) => q.get('ara') === 'ORN-U').length, 'her harfte istek gitmez').toBe(0);

  const g = page.viewportSize()!.width;
  if (g >= 1280) {
    await page.getByRole('button', { name: 'Emir sütunu' }).click();
    await page.getByRole('searchbox', { name: 'Emir süzgeci' }).fill('ue-7');
    await expect.poll(() => istekler.at(-1)?.get('s_emir')).toBe('ue-7');
    // 4284: sunucu süzgecinde değer listesi yoktur (sayfadaki değerler bütün listeyi temsil etmez); etkin süzgeç çip olur.
    await expect(page.getByRole('group', { name: 'Emir değerleri' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('group', { name: 'Etkin sütun süzgeçleri' }).getByRole('button', { name: /^Emir süzgecini kaldır/ })).toBeVisible();
    await page.getByRole('button', { name: 'Hareket sütunu' }).click();
    await page.getByRole('searchbox', { name: 'Hareket süzgeci' }).fill('sayım');
    await expect.poll(() => istekler.at(-1)?.get('s_islem')).toBe('sayım');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Sağlam sütunu' }).click();
    await expect(page.getByRole('searchbox', { name: 'Sağlam süzgeci' }), 'sunucunun süzmediği sütunda süzgeç yok').toHaveCount(0);
    await page.keyboard.press('Escape');
  } else if (g < 768) {
    // 4284: telefonda başlık yoktur; süzgeç araç satırındaki pencerededir ve aynı sunucu süzgecine gider.
    await page.getByRole('button', { name: 'Sütunda süz', exact: true }).click();
    const pencere = page.getByRole('dialog', { name: 'Sütunda süz' });
    await pencere.locator('summary > span:first-child', { hasText: /^Emir$/ }).click();
    await pencere.getByRole('searchbox', { name: 'Emir süzgeci' }).fill('ue-8');
    await expect.poll(() => istekler.at(-1)?.get('s_emir')).toBe('ue-8');
    await expect(pencere.getByRole('group', { name: 'Emir değerleri' })).toHaveCount(0);
    await pencere.getByRole('button', { name: 'Sonuçları göster' }).click();
    await expect(page.getByRole('button', { name: 'Sütunda süz (1)' })).toBeVisible();
    await expect(page.getByRole('group', { name: 'Etkin sütun süzgeçleri' }).getByRole('button', { name: /^Emir süzgecini kaldır/ })).toBeVisible();
  }

  const [indirme] = await Promise.all([page.waitForEvent('download'), csvIste(page)]);
  const csv = readFileSync(await indirme.path(), 'utf8').split(/\r?\n/).filter((l) => l !== '');
  expect(csv.length, 'başlık + bütün eşleşen satırlar (sayfada 3)').toBe(1 + tumu.length);
  expect(csvIstekleri.at(-1)?.get('ara')).toBe('ORN-UE');
  if (g >= 1280) expect(csvIstekleri.at(-1)?.get('s_emir')).toBe('ue-7');
  const baslik = csv[0]!.split(';');
  const saglam = baslik.indexOf('"Sağlam"');
  expect(saglam).toBeGreaterThan(-1);
  expect(csv.find((l) => l.includes('"Çalışma"'))?.split(';')[saglam]).toBe('"12"');
  expect(csv.filter((l) => l.split(';')[saglam] === `"${String(SAYIM.saglam)}"`).length, 'Düzelt düğmeli Sağlam hücresi sayı').toBeGreaterThan(0);
  expect(csv.some((l) => l.includes('Düzelt')), 'CSV\'de düğme metni yok').toBe(false);

  csvCok = true;
  await csvIste(page);
  await expect(page.getByText('ORN çok kayıt; aralığı ya da süzgeci daraltın.')).toBeVisible();
  await sayfaTasmaz(page);
});

test('Kayıtlar: Saat sırası / Emre göre, grup toplamları, seçim kalır', async ({ page, ac }) => {
  const satirlar = [
    ...SATIRLAR,
    { ...BOS, id: 'k4', zaman: '2026-12-05T06:30:00Z', asama: 'uretim', islem: 'Çalışma', sonuc: 'yazildi', emir: { id: 7, no: 'ORN-UE-7' },
      parca: { no: 'ORN-PRC-1', ad: 'ORN Flanş' }, adim: { id: 2, opNo: 10, ad: 'ORN Kesim' }, saglam: 15, hurda: 2 },
    { ...BOS, id: 'r5', zaman: '2026-12-05T06:20:00Z', asama: 'uretim', islem: 'Sağlam sayım', sonuc: 'reddedildi', emir: { id: 7, no: 'ORN-UE-7' },
      adim: { id: 3, opNo: 20, ad: 'ORN Tornalama' }, saglam: 9, hurda: 4 },
  ];
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap(satirlar as typeof SATIRLAR) }));
  await ac('/uretim-emirleri/kayitlar');
  const tablo = page.getByRole('table', { name: 'Üretim kayıtları' });
  const saat = page.getByRole('button', { name: 'Saat sırası' });
  const emre = page.getByRole('button', { name: 'Emre göre' });
  await expect(saat).toHaveAttribute('aria-pressed', 'true');
  await expect(tablo.getByText('Biten 12 · Hurda 3')).toHaveCount(0);

  await emre.click();
  await expect(emre).toHaveAttribute('aria-pressed', 'true');
  await expect(tablo.getByText('Biten 12 · Hurda 3')).toBeVisible();
  await expect(tablo.getByText('Sağlam 12 · Hurda 1')).toBeVisible();
  await expect(tablo.getByText('Sağlam 15 · Hurda 2')).toBeVisible();
  // Kayıt sayısı kendi rozetinde (reddedilen dahil), toplamın devamı değil; toplamların listelenenden olduğu yazılır.
  await expect(tablo.getByText('4 kayıt', { exact: true })).toBeVisible();
  await expect(page.getByText('Toplamlar listelenen kayıtlardan; süzgeç ve sayfa değişince değişir.')).toBeVisible();
  // Emirsiz kayıt da kaybolmaz, sonda kendi başlığıyla durur.
  await expect(tablo.getByText('Emirsiz', { exact: true })).toBeVisible();
  await sayfaTasmaz(page);
  await page.screenshot({ path: test.info().outputPath('uretim-akisi-emre-gore.png'), fullPage: true });

  await page.reload();
  await expect(page.getByRole('button', { name: 'Emre göre' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Saat sırası' }).click();
  await expect(tablo.getByText('Biten 12 · Hurda 3')).toHaveCount(0);
  await sayfaTasmaz(page);
});

// 5425: "Üretim ekle" form olarak açılır; tek Kaydet sunucuya bir komut gönderir. Reddedilen giriş sunucunun iletisiyle formda kalır.
const UE7 = { emir: 'ORN-UE-7 · ORN Flanş · 50 adet', operasyon: 'OP 30 ORN Taşlama' } as const;
const FASON = { emir: 'ORN-UE-7 · ORN Flanş · 40 adet', operasyon: 'OP 40 ORN Kaplama · fason' } as const;
const SECENEKLER = {
  emirler: [{ id: 7, no: 'ORN-UE-7', parca: 'ORN Flanş', adet: 50, siparis: { no: 'SP-ORN-0007', satirNo: 1, adet: '120' }, adimlar: [
    { id: 31, opNo: 30, ad: 'ORN Taşlama', makineId: 4, makineler: [{ id: 4, kod: 'ORN-TAŞ-1', ad: 'ORN-TAŞ-1' }, { id: 6, kod: 'ORN-TAŞ-2', ad: 'ORN-TAŞ-2' }], operatorIdleri: [2], giren: 40, girilen: 8, tur: 'uretim', fason: null },
  ] }],
  operatorler: [{ id: 2, ad: 'ORN Operatör' }],
  hurdaNedenleri: [{ id: 5, ad: 'ORN Çapak' }],
};

test('Üretim ekle: form açılır, eksik alanlar işaretlenir, Kaydet komutu gider; ret formda kalır; sayfa taşmaz', async ({ page, ac }) => {
  await page.clock.setSystemTime(new Date('2026-12-06T15:00:00+03:00'));
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap(SATIRLAR) }));
  await page.route('**/api/adimli-emirler/elle-hareket/secenekler', (r) => r.fulfill({ json: SECENEKLER }));
  const govdeler: unknown[] = [];
  let ret = false;
  await page.route('**/api/adimli-emirler/7/elle-hareket', (r) => {
    govdeler.push(r.request().postDataJSON());
    return ret
      ? r.fulfill({ status: 409, json: { kod: 'CAKISMA', mesaj: 'ORN bu adım terminalde açık' } })
      : r.fulfill({ json: { hareketId: 1, uyari: null } });
  });
  await ac('/uretim-emirleri/kayitlar');
  const form = await uretimFormuAc(page);
  // Boş form yazılmaz: eksikler alanında yazılır, odak ilk eksik alandadır.
  await formuKaydet(page);
  await expect(form.getByRole('button', { name: 'Kaydet (4 eksik)' })).toBeVisible();
  await expect(form.getByRole('button', { name: 'Emir', exact: true })).toBeFocused();
  expect(govdeler).toEqual([]);
  await sayfaTasmaz(page);
  await page.screenshot({ path: test.info().outputPath('uretim-ekle-eksik.png') });

  await uretimFormuDoldur(page, { ...UE7, saglam: '40', hurda: '2', neden: 'ORN Çapak', ureten: 'ORN Operatör', baslangic: ['2026-12-05', '08:00'], bitis: ['2026-12-05', '10:30'] });
  // Atanmış makine görünür; dokunulmazsa gövdede boş gider (sunucu atanmış makineyle başlatır).
  await expect(form.getByLabel('Makine', { exact: true })).toHaveValue('4');
  await expect(form.getByText('Giren 40, girilen 8, kalan 32. Emir adedi 50, sipariş adedi 120.')).toBeVisible();
  await expect(form.getByText('Giriş başlatır, giren adet bitirir.')).toBeVisible();
  await expect(form.getByRole('button', { name: 'Kaydet', exact: true })).toBeVisible();
  await sayfaTasmaz(page);
  await page.screenshot({ path: test.info().outputPath('uretim-ekle.png') });
  await formuKaydet(page);
  await expect(page.getByText('Üretim girişi yazıldı.')).toBeVisible();
  await expect(form).toHaveCount(0);
  const beklenen = await page.evaluate(() => [new Date(2026, 11, 5, 8, 0).toISOString(), new Date(2026, 11, 5, 10, 30).toISOString()]);
  expect(govdeler).toEqual([{
    isEmriId: 31, baslangic: beklenen[0], bitis: beklenen[1], saglam: 40, hurda: 2, hurdaNedeniId: 5, operatorId: 2, makineId: null, not: null,
  }]);

  // "Kaydet ve yeni": emir, operasyon ve üreten kalır, adetler boşalır, odak Sağlam'dadır.
  await uretimFormuAc(page);
  await uretimFormuDoldur(page, { ...UE7, saglam: '5', ureten: 'ORN Operatör' });
  await form.getByRole('button', { name: 'Kaydet ve yeni' }).click();
  await expect.poll(() => govdeler.length).toBe(2);
  await expect(form.getByLabel('Sağlam', { exact: true })).toBeFocused();
  await expect(form.getByLabel('Sağlam', { exact: true })).toHaveValue('');
  await expect(uretimAlani(page, 'Operasyon')).toHaveValue('31');
  await expect(uretimAlani(page, 'Üreten')).toHaveValue('2');

  // Ret formda kalır. Enter sıradaki kutuya geçer, Ctrl+Enter kaydeder.
  ret = true;
  await form.getByLabel('Sağlam', { exact: true }).fill('6');
  await page.keyboard.press('Enter');
  await expect(form.getByLabel('Hurda', { exact: true })).toBeFocused();
  expect(govdeler).toHaveLength(2);
  await page.keyboard.press('Control+Enter');
  await expect(form.getByText('ORN bu adım terminalde açık')).toBeVisible();
  await expect(form.getByLabel('Sağlam', { exact: true })).toHaveValue('6');
  await sayfaTasmaz(page);
  // Yazılmış adet sorulmadan silinmez.
  await form.getByRole('button', { name: 'Vazgeç' }).click();
  await page.getByRole('dialog', { name: 'Kaydedilmemiş değişiklikler' }).getByRole('button', { name: 'Kaydetmeden çık' }).click();
  await expect(form).toHaveCount(0);
});

// 4269: elle giriş tekrar korumalı uca istek kimliğiyle gider: sonucu bilinmeyen hatadan (ağ) sonra aynı giriş aynı kimlikle yeniden
// gider (sunucu ikinci kez yazmaz); alan değişince ya da sunucu kesin reddedince yeni kimlik.
test('Üretim ekle: istek kimliği girişe bağlı; ağ hatasında korunur, değişiklikte ve kesin retten sonra yenilenir', async ({ page, ac }) => {
  await page.clock.setSystemTime(new Date('2026-12-06T15:00:00+03:00'));
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap(SATIRLAR) }));
  await page.route('**/api/adimli-emirler/elle-hareket/secenekler', (r) => r.fulfill({ json: SECENEKLER }));
  const kimlikler: string[] = [];
  let kip: 'kopuk' | 'ret' | 'tamam' = 'kopuk';
  await page.route('**/api/adimli-emirler/7/elle-hareket', (r) => {
    kimlikler.push(r.request().headers()['istek-kimligi'] ?? '');
    if (kip === 'kopuk') return r.abort('failed');
    return kip === 'ret'
      ? r.fulfill({ status: 409, json: { kod: 'CAKISMA', mesaj: 'ORN bu adım terminalde açık' } })
      : r.fulfill({ json: { hareketId: 1, uyari: null } });
  });
  await ac('/uretim-emirleri/kayitlar');
  const form = await uretimFormuAc(page);
  await uretimFormuDoldur(page, { ...UE7, saglam: '40', ureten: 'ORN Operatör', baslangic: ['2026-12-05', '08:00'], bitis: ['2026-12-05', '10:30'] });
  const kaydetVeBekle = async (n: number) => {
    await formuKaydet(page);
    await expect.poll(() => kimlikler.length, { timeout: 15_000 }).toBe(n);
    await expect(form.getByRole('button', { name: 'Kaydet', exact: true })).toBeEnabled();
  };

  // Ağ hatası: iç yeniden denemeler ve sonraki Kaydet aynı kimlikle.
  await kaydetVeBekle(3);
  await kaydetVeBekle(6);
  expect(kimlikler[0]).toMatch(/^[0-9a-f-]{36}$/);
  expect(new Set(kimlikler).size, 'ağ hatasından sonra kimlik korunur').toBe(1);

  // Alan değişince yeni kimlik (aynı kimlikle başka gövde gitmez).
  await form.getByLabel('Sağlam', { exact: true }).fill('4');
  kip = 'ret';
  await kaydetVeBekle(7);
  expect(kimlikler[6], 'giriş değişince yeni kimlik').not.toBe(kimlikler[0]);
  await expect(form.getByText('ORN bu adım terminalde açık')).toBeVisible();

  // Kesin retten sonra yeni kimlik.
  kip = 'tamam';
  await formuKaydet(page);
  await expect(page.getByText('Üretim girişi yazıldı.')).toBeVisible();
  expect(kimlikler).toHaveLength(8);
  expect(kimlikler[7], 'kesin retten sonra yeni kimlik').not.toBe(kimlikler[6]);
});

// 4275 (kart madde 6): Uyarıyla geç'li engeller onaysız girişte 409 listesiyle gelir; formda "Onay bekliyor", engel adı ve metniyle liste
// ve "Onaylayıp yaz". Onay aynı gövdeyi engelOnayi ile, yeni istek kimliğiyle gönderir (Risk e5).
test('Üretim ekle 4275: onay yalnız sorulan girişe verilir; giriş değişince liste düşer, "Kaydet ve yeni"nin sonraki girişi onaysız gider', async ({ page, ac }) => {
  await page.clock.setSystemTime(new Date('2026-12-06T15:00:00+03:00'));
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap(SATIRLAR) }));
  await page.route('**/api/adimli-emirler/elle-hareket/secenekler', (r) => r.fulfill({ json: SECENEKLER }));
  const gelen: Record<string, unknown>[] = [];
  await page.route('**/api/adimli-emirler/7/elle-hareket', (r) => {
    const govde = r.request().postDataJSON() as Record<string, unknown>;
    gelen.push(govde);
    return govde.engelOnayi === true
      ? r.fulfill({ json: { hareketId: gelen.length, uyari: null } })
      : r.fulfill({ status: 409, json: { kod: 'CAKISMA', mesaj: 'Giriş 1 engeli uyarıyla geçecek; listeyi onaylayınca yazılır.', ayrinti: { elleEngelleri: [
        { kod: 'yetkinlik', metin: `ORN istasyon yetkinliği yok (${String(govde.saglam)}).` },
      ] } } });
  });
  const gidenler = () => gelen.map((g) => [g.saglam, g.engelOnayi]);
  await ac('/uretim-emirleri/kayitlar');
  const form = await uretimFormuAc(page);
  await uretimFormuDoldur(page, { ...UE7, saglam: '30', ureten: 'ORN Operatör' });
  await form.getByRole('button', { name: 'Kaydet ve yeni' }).click();
  const liste = form.getByRole('list', { name: 'Uyarıyla geçilecek engeller' });
  await expect(liste).toContainText('(30)');
  expect(gidenler()).toEqual([[30, undefined]]);
  // Onay basılan düğmenin işini sürdürür: giriş yazılır, form sıradaki girişle açık kalır.
  await form.getByRole('button', { name: 'Onaylayıp yaz' }).click();
  await expect.poll(gidenler).toEqual([[30, undefined], [30, true]]);
  await expect(liste).toHaveCount(0);
  await expect(form.getByLabel('Sağlam', { exact: true })).toHaveValue('');
  await form.getByLabel('Sağlam', { exact: true }).fill('40');
  await formuKaydet(page);
  await expect(liste).toContainText('(40)');
  expect(gelen.at(-1)?.engelOnayi, 'sonraki giriş onaysız gider').toBeUndefined();
  await form.getByLabel('Sağlam', { exact: true }).fill('31');
  await expect(liste, 'değişen girişin listesi düşer').toHaveCount(0);
  await formuKaydet(page);
  await expect(liste).toContainText('(31)');
  expect(gelen.at(-1)?.engelOnayi, 'değişen giriş onaysız gider').toBeUndefined();
});

test('Üretim ekle 4275: engel listesi formda onaylanır; onay engelOnayi ile yeni kimlikle gider; sayfa taşmaz', async ({ page, ac }) => {
  await page.clock.setSystemTime(new Date('2026-12-06T15:00:00+03:00'));
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap(SATIRLAR) }));
  await page.route('**/api/adimli-emirler/elle-hareket/secenekler', (r) => r.fulfill({ json: SECENEKLER }));
  const gelen: { kimlik: string; govde: Record<string, unknown> }[] = [];
  await page.route('**/api/adimli-emirler/7/elle-hareket', (r) => {
    const govde = r.request().postDataJSON() as Record<string, unknown>;
    gelen.push({ kimlik: r.request().headers()['istek-kimligi'] ?? '', govde });
    return govde.engelOnayi === true
      ? r.fulfill({ json: { hareketId: 1, uyari: 'Uyarıyla geçilen engel: Makine o saatte dolu, Yetkinlik yok.' } })
      : r.fulfill({ status: 409, json: { kod: 'CAKISMA', mesaj: 'Giriş 2 engeli uyarıyla geçecek; listeyi onaylayınca yazılır.', ayrinti: { elleEngelleri: [
        { kod: 'makine-dolu', metin: 'ORN-TAŞ-1 girilen aralıkta başka bir işte çalışıyor: ORN-UE-9.' },
        { kod: 'yetkinlik', metin: 'ORN istasyon yetkinliği yok.' },
      ] } } });
  });
  await ac('/uretim-emirleri/kayitlar');
  const form = await uretimFormuAc(page);
  await uretimFormuDoldur(page, { ...UE7, saglam: '40', ureten: 'ORN Operatör', baslangic: ['2026-12-05', '08:00'], bitis: ['2026-12-05', '10:30'] });
  await formuKaydet(page);
  const liste = form.getByRole('list', { name: 'Uyarıyla geçilecek engeller' });
  await expect(liste.getByRole('listitem')).toHaveText([
    'Makine o saatte dolu ORN-TAŞ-1 girilen aralıkta başka bir işte çalışıyor: ORN-UE-9.', 'Yetkinlik yok ORN istasyon yetkinliği yok.',
  ]);
  await expect(form.getByText('Onay bekliyor', { exact: true })).toBeVisible();
  expect(gelen).toHaveLength(1);
  expect(gelen[0]!.govde.engelOnayi, 'ilk gönderim onaysız').toBeUndefined();
  const kutu = (await form.boundingBox())!;
  const metin = (await liste.boundingBox())!;
  expect(metin.x + metin.width, 'engel metni pencerenin içinde').toBeLessThanOrEqual(kutu.x + kutu.width);
  await sayfaTasmaz(page);
  await form.getByRole('button', { name: 'Onaylayıp yaz' }).click();
  await expect(page.getByText('Üretim girişi yazıldı.')).toBeVisible();
  expect(gelen).toHaveLength(2);
  expect(gelen[1]!.govde.engelOnayi).toBe(true);
  const { engelOnayi: _o, ...onayli } = gelen[1]!.govde;
  expect(onayli, 'onay aynı girişi gönderir').toEqual(gelen[0]!.govde);
  expect(gelen[1]!.kimlik, 'onaylı gönderim yeni istek kimliğiyle').not.toBe(gelen[0]!.kimlik);
  await expect(liste).toHaveCount(0);
});

// 4270: Üreten operasyonun istasyonunda çalışabilen operatörlerdir; tek adımlı emirde operasyon, tek adaylı operasyonda Üreten
// kendiliğinden seçilir.
const SECENEKLER_4270 = {
  emirler: [
    { id: 7, no: 'ORN-UE-7', parca: 'ORN Flanş', adet: 10, siparis: null, adimlar: [
      { id: 31, opNo: 30, ad: 'ORN Taşlama', makineId: null, makineler: [{ id: 4, kod: 'ORN-TAŞ-1', ad: 'ORN-TAŞ-1' }, { id: 6, kod: 'ORN-TAŞ-2', ad: 'ORN-TAŞ-2' }], operatorIdleri: [2], giren: 10, girilen: 0, tur: 'uretim', fason: null },
    ] },
    { id: 8, no: 'ORN-UE-8', parca: 'ORN Mil', adet: 5, siparis: null, adimlar: [
      { id: 41, opNo: 10, ad: 'ORN Tornalama', makineId: null, makineler: [{ id: 9, kod: 'ORN-TRN-1', ad: 'ORN-TRN-1' }], operatorIdleri: [2, 3], giren: 5, girilen: 0, tur: 'uretim', fason: null },
      { id: 42, opNo: 20, ad: 'ORN Frezeleme', makineId: null, makineler: [{ id: 10, kod: 'ORN-FRZ-1', ad: 'ORN-FRZ-1' }], operatorIdleri: [3], giren: 0, girilen: 0, tur: 'uretim', fason: null },
    ] },
  ],
  operatorler: [{ id: 2, ad: 'ORN Operatör' }, { id: 3, ad: 'ORN Operatör İki' }, { id: 5, ad: 'ORN Başka Merkez' }],
  hurdaNedenleri: [{ id: 5, ad: 'ORN Çapak' }],
};

test('Üretim ekle: seçim alanları operasyona göre süzülür, tek aday kendiliğinden seçilir; emir değişince önceki seçimler bırakılır', async ({ page, ac }) => {
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap(SATIRLAR) }));
  await page.route('**/api/adimli-emirler/elle-hareket/secenekler', (r) => r.fulfill({ json: SECENEKLER_4270 }));
  await ac('/uretim-emirleri/kayitlar');
  const form = await uretimFormuAc(page);
  const alan = (ad: string) => uretimAlani(page, ad);
  const basliklar = async (ad: string) => (await alan(ad).locator('option').allInnerTexts()).map((x) => x.trim());
  // 4394: emir yazarak aranır; liste bütün girilebilir emirleri başlıklarıyla taşır.
  await form.getByRole('button', { name: 'Emir', exact: true }).click();
  await expect(page.getByRole('listbox', { name: 'Emir', exact: true }).getByRole('option')).toHaveText(['ORN-UE-7 · ORN Flanş · 10 adet', 'ORN-UE-8 · ORN Mil · 5 adet']);
  await page.keyboard.press('Escape');
  await expect(form, 'Escape yalnız listeyi kapatır').toBeVisible();
  // Operasyon seçilmeden Üreten bütün operatörlerdir.
  await expect(alan('Operasyon')).toBeDisabled();
  expect(await basliklar('Üreten')).toEqual(['Seçin', 'ORN Operatör', 'ORN Operatör İki', 'ORN Başka Merkez']);
  // Yazılan numara listeyi daraltır, Enter ilk uyanı seçer. İki adımlı emirde operasyon seçilmez.
  await form.getByRole('button', { name: 'Emir', exact: true }).click();
  await page.keyboard.type('ue-8');
  await page.keyboard.press('Enter');
  await expect(form.getByRole('button', { name: 'Emir', exact: true })).toContainText('ORN-UE-8');
  await expect(alan('Operasyon')).toHaveValue('');
  expect(await basliklar('Operasyon')).toEqual(['Seçin', 'OP 10 ORN Tornalama', 'OP 20 ORN Frezeleme']);
  await alan('Operasyon').selectOption({ label: 'OP 20 ORN Frezeleme' });
  await expect(form.getByText('Önceki operasyon parça vermedi. Emir adedi 5, siparişsiz.')).toBeVisible();
  expect(await basliklar('Makine')).toEqual(['Operasyonun makinesi', 'ORN-FRZ-1']);
  // Operasyonun tek adayı kendiliğinden seçilir, liste yalnız odur.
  expect(await basliklar('Üreten')).toEqual(['Seçin', 'ORN Operatör İki']);
  await expect(alan('Üreten')).toHaveValue('3');
  // İki adaylı operasyonda uygun kalan üreten korunur.
  await alan('Operasyon').selectOption({ label: 'OP 10 ORN Tornalama' });
  expect(await basliklar('Üreten')).toEqual(['Seçin', 'ORN Operatör', 'ORN Operatör İki']);
  await expect(alan('Üreten')).toHaveValue('3');
  await alan('Makine').selectOption({ label: 'ORN-TRN-1' });
  // Tek adımlı emirde operasyon ve tek adaylı Üreten kendiliğinden gelir; elle seçilen makine bırakılır.
  await emirSec(page, 'ORN-UE-7 · ORN Flanş · 10 adet');
  await expect(alan('Operasyon')).toHaveValue('31');
  await expect(alan('Üreten')).toHaveValue('2');
  await expect(alan('Makine')).toHaveValue('');
  await sayfaTasmaz(page);
});

// 4248 E1 (madde 3 a): "Üretim ekle" yalnız uretim-emirleri.uretim-ekle işlemiyle görünür. Kalite akışı okur, giriş düğmesi yoktur;
// adım yazabilen planlama girer.
const uretimEkleGorunur = async ({ page, ac }: { page: Page; ac: (yol: string) => Promise<unknown> }, gorur: boolean): Promise<void> => {
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap(SATIRLAR) }));
  await ac('/uretim-emirleri/kayitlar');
  await expect(page.getByRole('table', { name: 'Üretim kayıtları' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Üretim ekle' })).toHaveCount(gorur ? 1 : 0);
};
test.describe('Kayıtlar yetkisiz: kalite', () => {
  test.use({ hesap: 'ornek.kalite' });
  test('ornek.kalite için Üretim ekle görünmez', async ({ page, ac }) => { await uretimEkleGorunur({ page, ac }, false); });
});
test.describe('Kayıtlar yetkili: planlama', () => {
  test.use({ hesap: 'ornek.planlama' });
  test('ornek.planlama için Üretim ekle görünür', async ({ page, ac }) => { await uretimEkleGorunur({ page, ac }, true); });
});

// Test 4276-3 maddeleri 2-5: süzgeç ya da arama değişince sayfa 1; üst aramanın metni tablo aramasına ve isteğe gider;
// Emre göre açıkken CSV emre göre sıralı; kayıt yokken CSV düğmesi pasif.
test('Kayıtlar 4276-3b: arama sayfa 1e döner, üst arama tabloya geçer, Emre göre CSV sıralı, boş listede CSV pasif', async ({ page, ac }) => {
  const istekler: URLSearchParams[] = [];
  let bos = false;
  await page.route('**/api/akis/uretim-akisi?*', (r) => {
    istekler.push(new URL(r.request().url()).searchParams);
    return r.fulfill({ json: bos ? cevap([]) : { ...cevap(SATIRLAR), toplam: 120 } });
  });
  const temel = SATIRLAR[1]!;
  const csvSatirlari = [
    { ...temel, id: 'a1', zaman: '2026-12-05T11:00:00Z', emir: { id: 7, no: 'ORN-UE-7' } },
    { ...temel, id: 'b1', zaman: '2026-12-05T10:30:00Z', emir: { id: 8, no: 'ORN-UE-8' } },
    { ...temel, id: 'a2', zaman: '2026-12-05T10:00:00Z', emir: { id: 7, no: 'ORN-UE-7' } },
  ];
  await page.route('**/api/akis/uretim-akisi/csv?*', (r) => r.fulfill({ json: { satirlar: csvSatirlari } }));
  await ac('/uretim-emirleri/kayitlar?ara=ORN-UE');
  const arama = page.getByRole('searchbox', { name: 'Kayıtlarda ara' });
  await expect(arama, 'üst aramanın metni tablo aramasında').toHaveValue('ORN-UE');
  await expect.poll(() => istekler.at(-1)?.get('ara')).toBe('ORN-UE');
  // Sayfa açıkken adres değişince (genel arama) tablo araması da değişir.
  await page.evaluate(() => { history.pushState({}, '', '/uretim-emirleri/kayitlar?ara=ORN-UE-9'); dispatchEvent(new PopStateEvent('popstate')); });
  await expect(arama).toHaveValue('ORN-UE-9');
  await expect.poll(() => istekler.at(-1)?.get('ara')).toBe('ORN-UE-9');

  await page.getByRole('button', { name: 'Sonraki sayfa' }).first().click();
  await expect.poll(() => istekler.at(-1)?.get('sayfa')).toBe('2');
  await arama.fill('ORN-UE-7');
  await expect.poll(() => istekler.at(-1)?.get('ara')).toBe('ORN-UE-7');
  expect(istekler.at(-1)?.get('sayfa'), 'arama değişince sayfa 1').toBe('1');

  await page.getByRole('button', { name: 'Emre göre' }).click();
  const [indirme] = await Promise.all([page.waitForEvent('download'), csvIste(page)]);
  const csv = readFileSync(await indirme.path(), 'utf8').split(/\r?\n/).filter((l) => l !== '');
  const emirSutunu = csv[0]!.split(';').indexOf('"Emir"');
  expect(emirSutunu).toBeGreaterThan(-1);
  const emirler = csv.slice(1).map((l) => l.split(';')[emirSutunu]);
  expect(emirler, 'Emre göre: aynı emrin satırları bitişik').toEqual(['"ORN-UE-7"', '"ORN-UE-7"', '"ORN-UE-8"']);

  bos = true;
  await arama.fill('ORN-YOK');
  await expect.poll(() => istekler.at(-1)?.get('ara')).toBe('ORN-YOK');
  await expect(page.getByText('Süzgece uyan kayıt yok')).toBeVisible();
  await page.locator('summary[aria-label="Tablo seçenekleri"]').click();
  await expect(page.getByRole('button', { name: 'CSV dışa aktar' }), 'kayıt yokken CSV pasif').toBeDisabled();
});

// 4248 E1b: satırdaki Düzelt. Yazılmış elle sayımında yan pencerede Düzelt; düzeltme taslağı aynı tabloya gelir (türündeki adet ve
// zorunlu neden yazılır), aynı Kaydet sunucuya düzeltme komutu gönderir. Terminal sayımında düğme yalnız sayım düzeltme yetkisiyle.
const SAYIM = { ...BOS, id: 's12', zaman: '2026-12-05T07:40:00Z', asama: 'uretim', islem: 'Sağlam sayım', kaynak: 'elle', sonuc: 'yazildi',
  emir: { id: 7, no: 'ORN-UE-7' }, adim: { id: 3, opNo: 20, ad: 'ORN Tornalama' }, ureten: { id: 2, ad: 'ORN Operatör' }, saglam: 40 };
const TERMINAL_SAYIMI = { ...SAYIM, id: 's13', zaman: '2026-12-05T07:30:00Z', kaynak: 'terminal', saglam: 5 };

test('Kayıtlar: Düzelt satırda yerinde düzeltme taslağı, yeni adet ve zorunlu neden, Kaydet düzeltme komutu', async ({ page, ac }) => {
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap([SAYIM, TERMINAL_SAYIMI] as unknown as typeof SATIRLAR) }));
  await page.route('**/api/adimli-emirler/elle-duzeltme/12', (r) => r.fulfill({
    json: { sayimId: 12, emirId: 7, tur: 'saglam', adet: 40, hurdaNedeniId: null, engel: null, hurdaNedenleri: [] },
  }));
  const govdeler: unknown[] = [];
  await page.route('**/api/adimli-emirler/7/elle-duzeltme', (r) => {
    govdeler.push(r.request().postDataJSON());
    return r.fulfill({ json: { hareketId: 9, uyari: null } });
  });
  await ac('/uretim-emirleri/kayitlar');
  const tablo = page.getByRole('table', { name: 'Üretim kayıtları' });
  // Düzelt satırın sağındaki İşlem sütununda (telefonda kartın altında); basınca satır yerinde düzeltme taslağına döner (yan pencere açılmaz).
  await tablo.getByRole('button', { name: 'Düzelt: 5 Ara 2026 10:40 Sağlam' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(tablo.locator('.tc-rozet').filter({ hasText: /^Düzelt$/ })).toBeVisible();
  await expect(tablo.getByRole('button', { name: /^Düzelt: 5 Ara 2026 10:40/ })).toHaveCount(0);
  // Taslak düzeltilen kaydı ve eski adedi gösterir.
  await expect(tablo.getByText('eski sağlam 40', { exact: true })).toBeVisible();
  await expect(tablo.getByRole('row').filter({ hasText: 'eski sağlam 40' })).toContainText('5 Ara 2026 10:40');
  // Yerinde: geniş ekranda yeni satır eklenmez, düzeltilen satır sırasında kalır (terminal satırı altında).
  if (page.viewportSize()!.width >= 768) {
    await expect(tablo.locator('tbody tr')).toHaveCount(2);
    await expect(tablo.locator('tbody tr').nth(1)).toContainText('5 Ara 2026 10:30');
  }
  // Açılan hücre Sağlam'dır (etkin adet 40 yazılı); yeni adet yazılır, Tab düzeltme nedenine geçer.
  await expect(page.locator('.tc-tablo textarea:focus')).toHaveValue('40');
  await page.keyboard.press('Control+A');
  await page.keyboard.type('38');
  await page.keyboard.press('Tab');
  await page.getByRole('button', { name: 'Kaydet (1)' }).click();
  await expect(page.getByText('1 hücre eksik; işaretli hücreleri doldurun.')).toBeVisible();
  expect(govdeler).toEqual([]);
  // İşaretli neden hücresi açılır, neden yazılır.
  await tablo.getByRole('button', { name: /^Düzeltme Düzeltme nedeni/ }).click();
  await page.keyboard.type('ORN sayım hatası');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Kaydet (1)' }).click();
  await expect(page.getByText('1 düzeltme yazıldı.')).toBeVisible();
  expect(govdeler).toEqual([{ sayimId: 12, adet: 38, hurdaNedeniId: null, neden: 'ORN sayım hatası' }]);
  await sayfaTasmaz(page);
});

const duzeltGorunur = async ({ page, ac }: { page: Page; ac: (yol: string) => Promise<void> }, elle: boolean, terminal: boolean) => {
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap([SAYIM, TERMINAL_SAYIMI] as unknown as typeof SATIRLAR) }));
  await ac('/uretim-emirleri/kayitlar');
  const tablo = page.getByRole('table', { name: 'Üretim kayıtları' });
  await expect(tablo.getByText('5 Ara 2026 10:40').first()).toBeVisible();
  for (const [zaman, gorur] of [['5 Ara 2026 10:40', elle], ['5 Ara 2026 10:30', terminal]] as const) {
    await expect(tablo.getByRole('button', { name: `Düzelt: ${zaman} Sağlam` })).toHaveCount(gorur ? 1 : 0);
    // 4401: Diğer düzeltmeler (Nötrle) Düzelt'le aynı koşulda görünür.
    await expect(tablo.getByRole('button', { name: new RegExp(`^Diğer düzeltmeler: ${zaman} Sağlam`) })).toHaveCount(gorur ? 1 : 0);
  }
};
test.describe('Kayıtlar Düzelt yetkisiz: kalite', () => {
  test.use({ hesap: 'ornek.kalite' });
  test('ornek.kalite için Düzelt yok', async ({ page, ac }) => { await duzeltGorunur({ page, ac }, false, false); });
});
test.describe('Kayıtlar Düzelt: planlama terminal sayımını düzeltemez', () => {
  test.use({ hesap: 'ornek.planlama' });
  test('ornek.planlama elle sayımda Düzelt görür, terminal sayımında görmez', async ({ page, ac }) => { await duzeltGorunur({ page, ac }, true, false); });
});

// 4401 D1: Düzelt'in yanındaki "Diğer düzeltmeler" menüsünden Nötrle. Neden zorunlu; gövde adet 0 ve notr işaretiyle gider; çift tık tek
// istek. Nötrlenen satır silinmez: "Geri alındı", nedeni "Nötrlendi: ..." ve eski adet üstü çizili; Düzelt ve menü kalkar.
// hedef verilirse her ölçüde ikinci resim hedef ortadayken (geniş tabloda satırın sonu: adet ve neden).
const resim4401 = async (page: Page, ad: string, hedef?: Locator, basaKaydir = true): Promise<void> => {
  const v = page.viewportSize()!;
  const cek = async (ek: string) => {
    // Menü düğmesine tık tabloyu yana kaydırır; ilk resimde satırın başı (Sonuç) görünsün. Açık menü düğmesine bağlı durur, kaydırılmaz.
    if (basaKaydir) await page.getByRole('table', { name: 'Üretim kayıtları' }).evaluate((e) => { for (let p = e.parentElement; p !== null; p = p.parentElement) p.scrollLeft = 0; });
    await page.screenshot({ path: test.info().outputPath(`4401-${ad}${ek}.png`) });
    if (hedef === undefined) return;
    await hedef.evaluate((e) => { e.scrollIntoView({ block: 'center', inline: 'center' }); });
    await page.screenshot({ path: test.info().outputPath(`4401-${ad}-hedef${ek}.png`) });
  };
  await cek('');
  const ikinci = v.width === 1280 ? { width: 1280, height: 1000, ek: '-1280x1000' } : v.width === 360 ? { width: 277, height: 600, ek: '-360-130' } : null;
  if (ikinci === null) return;
  await page.setViewportSize({ width: ikinci.width, height: ikinci.height });
  await cek(ikinci.ek);
  await page.setViewportSize(v);
};
const notrPenceresiniAc = async (page: Page) => {
  const tablo = page.getByRole('table', { name: 'Üretim kayıtları' });
  await tablo.getByRole('button', { name: /^Diğer düzeltmeler: 5 Ara 2026 10:40 Sağlam 40/ }).click();
  await page.getByRole('menuitem', { name: /Nötrle \(satırı sıfırla\)/ }).click();
  const pencere = page.getByRole('dialog', { name: 'Nötrle: ORN-UE-7 · OP 20' });
  await expect(pencere).toBeVisible();
  return { tablo, pencere };
};

test('Kayıtlar 4401: Nötrle menüden, neden zorunlu, çift tık tek istek; satır Geri alındı ve eski adet üstü çizili', async ({ page, ac }) => {
  let notrlendi = false;
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap([notrlendi
    ? { ...SAYIM, sonuc: 'geri_alindi', neden: 'Nötrlendi: ORN yanlış emre girilmiş' } : SAYIM] as unknown as typeof SATIRLAR) }));
  await page.route('**/api/adimli-emirler/elle-duzeltme/12', (r) => r.fulfill({
    json: { sayimId: 12, emirId: 7, tur: 'saglam', adet: 40, hurdaNedeniId: null, engel: null, kapanisKilitli: false, hurdaNedenleri: [] },
  }));
  const govdeler: unknown[] = [];
  await page.route('**/api/adimli-emirler/7/elle-duzeltme', async (r) => {
    govdeler.push(r.request().postDataJSON());
    await new Promise((s) => { setTimeout(s, 300); });
    notrlendi = true;
    return r.fulfill({ json: { hareketId: 9, uyari: null } });
  });
  await ac('/uretim-emirleri/kayitlar');
  const { tablo, pencere } = await notrPenceresiniAc(page);
  await expect(pencere.getByText('5 Ara 2026 10:40 Sağlam 40 satırı sıfırlanır', { exact: false })).toBeVisible();
  await resim4401(page, 'notr-pencere');
  await pencere.getByRole('button', { name: 'Nötrle', exact: true }).click();
  await expect(pencere.getByText('Nötrleme nedenini yazın.')).toBeVisible();
  expect(govdeler).toEqual([]);
  await pencere.getByLabel(/Nötrleme nedeni/).fill('ORN yanlış emre girilmiş');
  await pencere.getByRole('button', { name: 'Nötrle', exact: true }).dblclick();
  await expect(page.getByText('nötrlendi; satır "Geri alındı" olarak kaldı.', { exact: false })).toBeVisible();
  await expect(pencere).toHaveCount(0);
  expect(govdeler, 'çift tık tek istek').toEqual([{ sayimId: 12, adet: 0, hurdaNedeniId: null, neden: 'ORN yanlış emre girilmiş', notr: true }]);
  await expect(tablo.getByText('Geri alındı').filter({ visible: true }).first()).toBeVisible();
  await expect(tablo.getByText('Nötrlendi: ORN yanlış emre girilmiş')).toBeVisible();
  await expect(tablo.getByRole('button', { name: /^Düzelt: 5 Ara 2026 10:40/ })).toHaveCount(0);
  await expect(tablo.getByRole('button', { name: /^Diğer düzeltmeler/ })).toHaveCount(0);
  if (page.viewportSize()!.width >= 768) await expect(tablo.locator('s', { hasText: '40' })).toBeVisible();
  // Bildirim telefonda kartın üstüne biner: resimden önce kapatılır.
  await page.getByRole('button', { name: 'Bildirimi kapat' }).click();
  await resim4401(page, 'geri-alindi', tablo.getByText('Nötrlendi: ORN yanlış emre girilmiş'));
  await sayfaTasmaz(page);
});

test('Kayıtlar 4401: kapanış onaylıyken Nötrle pasif, neden bantta ve Kapanışı geri aç bağlantısı', async ({ page, ac }) => {
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap([SAYIM] as unknown as typeof SATIRLAR) }));
  await page.route('**/api/adimli-emirler/elle-duzeltme/12', (r) => r.fulfill({
    json: { sayimId: 12, emirId: 7, tur: 'saglam', adet: 40, hurdaNedeniId: null, kapanisKilitli: true, hurdaNedenleri: [],
      engel: 'Emrin kapanışı tamamlandı; kayıtları değişmez. Müdür gerekçeyle geri açabilir.' },
  }));
  const govdeler: unknown[] = [];
  await page.route('**/api/adimli-emirler/7/elle-duzeltme', (r) => { govdeler.push(r.request().postDataJSON()); return r.fulfill({ json: { hareketId: 9, uyari: null } }); });
  await ac('/uretim-emirleri/kayitlar');
  const { pencere } = await notrPenceresiniAc(page);
  await expect(pencere.getByText('Emrin kapanışı tamamlandı; kayıtları değişmez.', { exact: false })).toBeVisible();
  await expect(pencere.getByRole('link', { name: 'Kapanışı geri aç' })).toHaveAttribute('href', '/uretim-emirleri/kapanis?emir=7');
  await expect(pencere.getByRole('button', { name: 'Nötrle', exact: true })).toBeDisabled();
  await expect(pencere.getByLabel(/Nötrleme nedeni/)).toBeDisabled();
  await resim4401(page, 'kapanis-kilidi');
  expect(govdeler).toEqual([]);
  await sayfaTasmaz(page);
});

// 4401 D2: Kaydı düzelt. Pencere satırın kayıtlı değerleriyle dolu (emir, adım, kişi, makine, aralık, adet); yalnız yanlış olan değişir.
// Gövde eski sayım, neden ve doğru giriş; çift tık tek istek. Elle girişin Uyarıyla geç engeli çıkarsa liste, onayla yeni kimlikle.
const SECENEKLER_D2 = {
  emirler: [
    { id: 7, no: 'ORN-UE-7', parca: 'ORN Flanş', adet: 50, siparis: null, adimlar: [
      { id: 3, opNo: 20, ad: 'ORN Tornalama', makineId: 4, makineler: [{ id: 4, kod: 'ORN-TRN-1', ad: 'ORN-TRN-1' }, { id: 6, kod: 'ORN-TRN-2', ad: 'ORN-TRN-2' }],
        operatorIdleri: [2, 8], giren: 50, girilen: 40, tur: 'uretim', fason: null },
    ] },
    { id: 9, no: 'ORN-UE-9', parca: 'ORN Mil', adet: 20, siparis: null, adimlar: [
      { id: 41, opNo: 10, ad: 'ORN Kesim', makineId: null, makineler: [], operatorIdleri: [2, 8], giren: 20, girilen: 0, tur: 'uretim', fason: null },
    ] },
  ],
  operatorler: [{ id: 2, ad: 'ORN Operatör' }, { id: 8, ad: 'ORN Usta' }],
  hurdaNedenleri: [{ id: 5, ad: 'ORN Çapak' }],
};
const BILGI_D2 = {
  sayimId: 12, emirId: 7, tur: 'saglam', adet: 40, hurdaNedeniId: null, engel: null, kapanisKilitli: false, hurdaNedenleri: [{ id: 5, ad: 'ORN Çapak' }],
  kayit: { isEmriId: 3, operatorId: 2, makineId: 4, baslangic: '2026-12-05T05:00:00Z', bitis: '2026-12-05T07:40:00Z' },
};

test('Kayıtlar 4401 D2: Kaydı düzelt önceki değerlerle dolu, yalnız kişi değişir; neden zorunlu, çift tık tek istek; engel onayı yeni kimlikle', async ({ page, ac }) => {
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap([SAYIM] as unknown as typeof SATIRLAR) }));
  await page.route('**/api/adimli-emirler/elle-duzeltme/12', (r) => r.fulfill({ json: BILGI_D2 }));
  await page.route('**/api/adimli-emirler/elle-hareket/secenekler', (r) => r.fulfill({ json: SECENEKLER_D2 }));
  const istekler: { govde: Record<string, unknown>; kimlik: string | undefined }[] = [];
  await page.route('**/api/adimli-emirler/7/elle-yeniden-yaz', async (r) => {
    istekler.push({ govde: r.request().postDataJSON() as Record<string, unknown>, kimlik: r.request().headers()['istek-kimligi'] });
    await new Promise((s) => { setTimeout(s, 300); });
    if (istekler.length === 1) {
      return r.fulfill({ status: 409, json: { kod: 'CAKISMA', mesaj: 'Giriş 1 engeli uyarıyla geçecek; listeyi onaylayınca yazılır.', ayrinti: { elleEngelleri: [
        { kod: 'makine-dolu', metin: 'ORN-TRN-1 bu aralıkta ORN-UE-8 ile kayıtlı.' }] } } });
    }
    return r.fulfill({ json: { hareketId: 21, uyari: null } });
  });
  await ac('/uretim-emirleri/kayitlar');
  const tablo = page.getByRole('table', { name: 'Üretim kayıtları' });
  await tablo.getByRole('button', { name: /^Diğer düzeltmeler: 5 Ara 2026 10:40 Sağlam 40/ }).click();
  await expect(page.getByRole('menuitem')).toHaveCount(2);
  await resim4401(page, 'menu', undefined, false);
  // Resim için pencere boyu değişti: menü yeniden açılır.
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menuitem')).toHaveCount(0);
  await tablo.getByRole('button', { name: /^Diğer düzeltmeler: 5 Ara 2026 10:40 Sağlam 40/ }).click();
  await page.getByRole('menuitem', { name: /Kaydı düzelt/ }).click();
  const pencere = page.getByRole('dialog', { name: 'Kaydı düzelt: 5 Ara 2026 10:40 Sağlam' });
  await expect(pencere.getByLabel('Emir')).toHaveValue('7');
  await expect(pencere.getByLabel('Adım')).toHaveValue('3');
  await expect(pencere.getByLabel('Üreten')).toHaveValue('2');
  await expect(pencere.getByLabel('Makine')).toHaveValue('4');
  await expect(pencere.getByLabel('Başlangıç')).toHaveValue('05.12.2026 08:00');
  await expect(pencere.getByLabel('Bitiş')).toHaveValue('05.12.2026 10:40');
  await expect(pencere.getByLabel('Sağlam')).toHaveValue('40');
  await resim4401(page, 'kayit-duzelt');
  await pencere.getByLabel('Üreten').selectOption('8');
  await pencere.getByRole('button', { name: 'Düzeltmeyi yaz', exact: true }).click();
  await expect(pencere.getByText('Düzeltme nedenini yazın.')).toBeVisible();
  expect(istekler).toEqual([]);
  await pencere.getByLabel(/Düzeltme nedeni/).fill('ORN yanlış kişi');
  await pencere.getByRole('button', { name: 'Düzeltmeyi yaz', exact: true }).dblclick();
  await expect(pencere.getByText('ORN-TRN-1 bu aralıkta ORN-UE-8 ile kayıtlı.')).toBeVisible();
  expect(istekler, 'çift tık tek istek').toHaveLength(1);
  expect(istekler[0]!.govde).toEqual({ sayimId: 12, neden: 'ORN yanlış kişi', yeni: {
    uretimEmriId: 7, isEmriId: 3, baslangic: '2026-12-05T05:00:00.000Z', bitis: '2026-12-05T07:40:00.000Z', saglam: 40, hurda: 0,
    hurdaNedeniId: null, operatorId: 8, makineId: 4, not: null, engelOnayi: false,
  } });
  await expect(pencere.getByRole('button', { name: 'Düzeltmeyi yaz', exact: true })).toBeDisabled();
  await resim4401(page, 'kayit-duzelt-engel', pencere.getByRole('button', { name: 'Onaylayıp düzeltmeyi yaz' }));
  await pencere.getByRole('button', { name: 'Onaylayıp düzeltmeyi yaz' }).click();
  await expect(page.getByText('Kayıt düzeltildi: eski satır nötrlendi, doğru satır yazıldı.')).toBeVisible();
  await expect(pencere).toHaveCount(0);
  expect(istekler).toHaveLength(2);
  expect((istekler[1]!.govde.yeni as Record<string, unknown>).engelOnayi).toBe(true);
  expect(istekler[1]!.kimlik, 'onaylı gönderim yeni istek kimliğiyle').not.toBe(istekler[0]!.kimlik);
  await sayfaTasmaz(page);
});

test('Kayıtlar 4401 D2: başka emir seçilince adım sıfırlanır, doğru emrin adımı seçilir; adım bittiyse adım boş ve neden yazılı; kapanış onaylıysa form yok, neden ve bağlantı', async ({ page, ac }) => {
  let kapali = false;
  let bitti = false;
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap([SAYIM] as unknown as typeof SATIRLAR) }));
  await page.route('**/api/adimli-emirler/elle-duzeltme/12', (r) => r.fulfill({ json: kapali
    ? { ...BILGI_D2, kapanisKilitli: true, engel: 'Emrin kapanışı tamamlandı; kayıtları değişmez. Müdür gerekçeyle geri açabilir.' } : BILGI_D2 }));
  await page.route('**/api/adimli-emirler/elle-hareket/secenekler', (r) => r.fulfill({ json: bitti
    ? { ...SECENEKLER_D2, emirler: SECENEKLER_D2.emirler.map((e) => (e.id === 7 ? { ...e, adimlar: [] } : e)) } : SECENEKLER_D2 }));
  const govdeler: unknown[] = [];
  await page.route('**/api/adimli-emirler/7/elle-yeniden-yaz', (r) => { govdeler.push(r.request().postDataJSON()); return r.fulfill({ json: { hareketId: 21, uyari: null } }); });
  await ac('/uretim-emirleri/kayitlar');
  const tablo = page.getByRole('table', { name: 'Üretim kayıtları' });
  const ac2 = async () => {
    await tablo.getByRole('button', { name: /^Diğer düzeltmeler: 5 Ara 2026 10:40 Sağlam 40/ }).click();
    await page.getByRole('menuitem', { name: /Kaydı düzelt/ }).click();
    return page.getByRole('dialog', { name: 'Kaydı düzelt: 5 Ara 2026 10:40 Sağlam' });
  };
  let pencere = await ac2();
  await pencere.getByLabel('Emir').selectOption('9');
  await expect(pencere.getByLabel('Adım')).toHaveValue('');
  await pencere.getByLabel(/Düzeltme nedeni/).fill('ORN yanlış emir');
  await pencere.getByRole('button', { name: 'Düzeltmeyi yaz', exact: true }).click();
  await expect(pencere.getByText('Adımı seçin.')).toBeVisible();
  await pencere.getByLabel('Adım').selectOption('41');
  // Yazınca seçenekler yeniden okunur; o okumada satırın adımı artık bitmiş (seçeneklerde yok).
  bitti = true;
  await pencere.getByRole('button', { name: 'Düzeltmeyi yaz', exact: true }).click();
  await expect(pencere).toHaveCount(0);
  expect(govdeler).toHaveLength(1);
  expect((govdeler[0] as { yeni: Record<string, unknown> }).yeni).toMatchObject({ uretimEmriId: 9, isEmriId: 41 });
  pencere = await ac2();
  await expect(pencere.getByText('Satırın adımı bitti ya da elle girişe kapalı', { exact: false })).toBeVisible();
  await expect(pencere.getByLabel('Adım')).toHaveValue('');
  await resim4401(page, 'kayit-duzelt-adim-bitti');
  await pencere.getByRole('button', { name: 'Vazgeç' }).click();
  await expect(pencere).toHaveCount(0);
  kapali = true;
  pencere = await ac2();
  await expect(pencere.getByText('Emrin kapanışı tamamlandı; kayıtları değişmez.', { exact: false })).toBeVisible();
  await expect(pencere.getByRole('link', { name: 'Kapanışı geri aç' })).toHaveAttribute('href', '/uretim-emirleri/kapanis?emir=7');
  await expect(pencere.getByLabel('Emir')).toHaveCount(0);
  await expect(pencere.getByRole('button', { name: 'Düzeltmeyi yaz', exact: true })).toHaveCount(0);
  await resim4401(page, 'kayit-duzelt-kapanis');
  await sayfaTasmaz(page);
});

// 4248 D6 (4218 ek 1 A2, madde 10): Giren/Nereden/Çıkan/Nereye. Nereye'den yer seçilir, satırda miktar ve (rota dışıysa) gerekçeyle
// onaylanır: bırakınca teslim gövdesi gider; onaylanan teslim "Taşındı" ve Geri al'la görünür. Nereden depodan malzeme ister.
const IST_A = { tur: 'istasyon', ad: 'ORN İst A', konumId: 20, istasyonId: 3, firmaId: null, rota: false };
const AKIS_SATIRI = {
  ...SATIRLAR[1]!, giren: { malzemeId: 70, ad: 'ORN-HM-1', miktar: '6', birim: 'kg' }, nereden: { ...IST_A, rota: true, islem: null }, cikan: 12,
  nereye: { ...IST_A, islem: null },
};
const yerCevabi = (yon: string) => (yon === 'nereye'
  ? {
    yerler: [
      { tur: 'istasyon', ad: 'ORN İst B', konumId: 21, istasyonId: 4, firmaId: null, rota: true, serbest: null, pasif: null },
      { tur: 'ara_alan', ad: 'ORN Ara 1', konumId: 30, istasyonId: null, firmaId: null, rota: false, serbest: null, pasif: null },
    ],
    onay: { malzemeId: 71, statuId: 9, istasyonId: 3, kaynakKonumId: 20, serbest: '12', fasonIsEmriId: null },
  }
  : {
    yerler: [
      { ...IST_A, rota: true, serbest: '0.5', pasif: null },
      { tur: 'depo', ad: 'ORN Raf A-1', konumId: 40, istasyonId: null, firmaId: null, rota: false, serbest: '120', pasif: null },
    ],
    onay: { malzemeId: 70, statuId: null, istasyonId: 3, kaynakKonumId: null, serbest: null, fasonIsEmriId: null },
  });

// Arayüz bakışı resimleri: projenin genişliğinde, ayrıca 1280'de 1280x1000 ve 360'ta %130 yazı (277 px) ölçüsünde; hedef ortada.
const foto = async (page: Page, ad: string, hedef: Locator): Promise<void> => {
  const v = page.viewportSize()!;
  const cek = async (ek: string) => {
    await hedef.first().evaluate((e) => { e.scrollIntoView({ block: 'center' }); });
    await page.screenshot({ path: test.info().outputPath(`d6-${ad}${ek}.png`) });
  };
  await cek('');
  const ikinci = v.width === 1280 ? { width: 1280, height: 1000, ek: '-1280x1000' } : v.width === 360 ? { width: 277, height: 600, ek: '-360-130' } : null;
  if (ikinci === null) return;
  await page.setViewportSize({ width: ikinci.width, height: ikinci.height });
  await cek(ikinci.ek);
  await page.setViewportSize(v);
};

test('Kayıtlar: Nereye yer seçimi satırda onaylanır (bırakınca teslim, rota dışı gerekçe), sonra Geri al; Nereden depodan ister', async ({ page, ac }) => {
  let satir: Record<string, unknown> = AKIS_SATIRI;
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap([satir] as unknown as typeof SATIRLAR) }));
  await page.route('**/api/akis/uretim-akisi/yerler?*', (r) => r.fulfill({ json: yerCevabi(new URL(r.request().url()).searchParams.get('yon') ?? '') }));
  const govdeler: { yol: string; govde: Record<string, unknown> }[] = [];
  for (const yol of ['**/api/stok/teslimler/gonder', '**/api/stok/hareketler/77/geri-al', '**/api/stok/malzeme-istekleri/ac']) {
    await page.route(yol, (r) => {
      govdeler.push({ yol: new URL(r.request().url()).pathname, govde: r.request().postDataJSON() as Record<string, unknown> });
      if (yol.endsWith('gonder')) satir = { ...AKIS_SATIRI, nereye: { tur: 'ara_alan', ad: 'ORN Ara 1', konumId: 30, istasyonId: null, firmaId: null, rota: false, islem: { tur: 'teslim', id: 5, durum: 'alindi', hareketId: 77 } } };
      if (yol.endsWith('geri-al')) satir = AKIS_SATIRI;
      return r.fulfill({ json: {} });
    });
  }
  await ac('/uretim-emirleri/kayitlar');
  const tablo = page.getByRole('table', { name: 'Üretim kayıtları' });
  await expect(tablo.getByText('ORN-HM-1 6 kg')).toBeVisible();

  await tablo.getByRole('button', { name: 'Nereye seç: OP 20' }).click();
  const menu = page.getByRole('menu');
  await expect(menu.getByRole('menuitem', { name: 'İstasyon · ORN İst B (rota)' })).toBeVisible();
  await foto(page, 'nereye-liste', menu);
  await menu.getByRole('menuitem', { name: 'Ara alan · ORN Ara 1 · rota dışı, gerekçe ister' }).click();
  const onay = tablo.getByRole('group', { name: 'ORN-UE-7 · OP 20 ORN Tornalama: Taşı, ORN İst A → ORN Ara 1' });
  await expect(onay.getByLabel('Miktar (ad)')).toHaveValue('12');
  await expect(onay.getByText('ORN-UE-7 · OP 20 ORN Tornalama: Taşı, ORN İst A → ORN Ara 1, 12 ad')).toBeVisible();
  await onay.getByRole('button', { name: 'Onayla' }).click();
  await expect(onay.getByText('Rota dışı: gerekçe yazın (en az 3 karakter).')).toBeVisible();
  expect(govdeler, 'gerekçesiz gönderilmez').toHaveLength(0);
  await onay.getByLabel('Gerekçe (rota dışı)').fill('ORN tezgah dolu');
  await onay.getByLabel('Miktar (ad)').fill('5');
  await sayfaTasmaz(page);
  await foto(page, 'nereye-onay', onay);
  await onay.getByRole('button', { name: 'Onayla' }).click();
  await expect.poll(() => govdeler.length).toBe(1);
  expect(govdeler[0]!.govde).toMatchObject({
    malzemeId: 71, miktar: '5', statuId: 9, kaynak: { konumId: 20 }, hedef: { konumId: 30 }, uretimEmriId: 7, birak: true,
    akis: { isEmriId: 3, gerekce: 'ORN tezgah dolu' },
  });
  await expect(tablo.getByText('Taşındı')).toBeVisible();
  await foto(page, 'nereye-tasindi', tablo.getByText('Taşındı'));
  await tablo.getByRole('button', { name: 'Geri al: taşıma' }).click();
  await expect.poll(() => govdeler.at(-1)?.yol).toBe('/api/stok/hareketler/77/geri-al');
  await expect(tablo.getByText('Taşındı')).toHaveCount(0);

  await tablo.getByRole('button', { name: 'Nereden seç: OP 20' }).click();
  await expect(page.getByRole('menuitem', { name: /İstasyon · ORN İst A \(rota\)/ })).toHaveAttribute('aria-disabled', 'true');
  await page.getByRole('menuitem', { name: /Depo · ORN Raf A-1/ }).click();
  const istek = tablo.getByRole('group', { name: /Malzeme iste, ORN Raf A-1 → / });
  await istek.getByLabel('Miktar (kg)').fill('2,5');
  // 4401 D3 Arayüz: özet sarması Nereden onayına da yansır; resmi.
  await foto(page, 'nereden-onay', istek);
  await istek.getByRole('button', { name: 'Onayla' }).click();
  await expect.poll(() => govdeler.at(-1)?.yol).toBe('/api/stok/malzeme-istekleri/ac');
  expect(govdeler.at(-1)!.govde).toMatchObject({ malzemeId: 70, miktar: '2.5', istasyonId: 3, uretimEmriId: 7 });
  expect(govdeler.at(-1)!.govde).not.toHaveProperty('kaynakIstasyonId');
  await sayfaTasmaz(page);
});

test('Kayıtlar: Nereden pasif öğeler ve boş miktar, fason Nereye adet dolu, hal rozetleri ve istek iptali Geri al, yetkisizde öğe pasif', async ({ page, ac }) => {
  const ISTEK = { tur: 'istasyon', ad: 'ORN İst A', konumId: 20, istasyonId: 3, firmaId: null, rota: true, islem: { tur: 'istek', id: 61, durum: 'istendi', hareketId: null } };
  let satirlar: Record<string, unknown>[] = [
    { ...AKIS_SATIRI, id: 'h1', nereden: ISTEK, nereye: { ...IST_A, ad: 'ORN İst B', islem: { tur: 'teslim', id: 6, durum: 'yolda', hareketId: null } } },
    { ...AKIS_SATIRI, id: 'h2', adim: { id: 4, opNo: 30, ad: 'ORN Taşlama' }, nereden: { ...IST_A, islem: { tur: 'istek', id: 62, durum: 'alindi', hareketId: null } }, nereye: null },
  ];
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap(satirlar as unknown as typeof SATIRLAR) }));
  await page.route('**/api/akis/uretim-akisi/yerler?*', (r) => {
    const q = new URL(r.request().url()).searchParams;
    if (q.get('yon') === 'nereye' && q.get('isEmriId') === '4') {
      return r.fulfill({ json: {
        yerler: [{ tur: 'fason', ad: 'ORN Fason Kaplama', konumId: null, istasyonId: null, firmaId: 8, rota: true, serbest: null, pasif: null }],
        onay: { malzemeId: 71, statuId: 9, istasyonId: 3, kaynakKonumId: 20, serbest: '12', fasonIsEmriId: 5 },
      } });
    }
    return r.fulfill({ json: { ...yerCevabi(q.get('yon') ?? ''), ...(q.get('yon') === 'nereden' ? { yerler: [
      ...yerCevabi('nereden').yerler,
      { tur: 'ara_alan', ad: 'ORN Ara 1', konumId: 30, istasyonId: null, firmaId: null, rota: false, serbest: '3', pasif: null },
    ] } : {}) } });
  });
  const yollar: { yol: string; govde: unknown }[] = [];
  await page.route('**/api/stok/malzeme-istekleri/61', (r) => r.fulfill({ json: { istek: { id: 61, surum: 4 } } }));
  for (const yol of ['**/api/stok/malzeme-istekleri/61/iptal-et', '**/api/adimli-emirler/7/is-emirleri/5/fason-gidis']) {
    await page.route(yol, (r) => {
      yollar.push({ yol: new URL(r.request().url()).pathname, govde: r.request().postDataJSON() });
      if (yol.endsWith('iptal-et')) satirlar = satirlar.map((x) => (x.id === 'h1' ? { ...x, nereden: { ...IST_A, rota: true, islem: null } } : x));
      return r.fulfill({ json: yol.endsWith('fason-gidis') ? { hareketId: 1, tasinamayan: 5 } : {} });
    });
  }
  await ac('/uretim-emirleri/kayitlar');
  const tablo = page.getByRole('table', { name: 'Üretim kayıtları' });
  await expect(tablo.getByText('İstendi')).toBeVisible();
  await expect(tablo.getByText('Yolda')).toBeVisible();
  await expect(tablo.getByText('Teslim alındı')).toBeVisible();
  await expect(tablo.getByRole('button', { name: /^Geri al/ }), 'yoldaki ve alınmış istek geri alınmaz; yalnız açık istek').toHaveCount(1);
  await foto(page, 'hal-rozetleri', tablo.getByText('İstendi'));

  // Nereden: kendi istasyonu ve akış yeri pasif, nedenleriyle; depo seçilince miktar boş, kişi yazar.
  await tablo.getByRole('button', { name: 'Nereden seç: OP 30' }).click();
  await expect(page.getByRole('menuitem', { name: /ORN İst A/ })).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByRole('menuitem', { name: /ORN Ara 1/ })).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByRole('menu').getByText('Zaten bu istasyonda')).toBeVisible();
  await expect(page.getByRole('menu').getByText('Adım buradan kendisi tüketir')).toBeVisible();
  await foto(page, 'nereden-liste', page.getByRole('menu'));
  await page.getByRole('menuitem', { name: /ORN Raf A-1/ }).click();
  const istek = tablo.getByRole('group', { name: /OP 30 ORN Taşlama: Malzeme iste, ORN Raf A-1 → / });
  await expect(istek.getByLabel('Miktar (kg)')).toHaveValue('');
  await istek.getByRole('button', { name: 'Onayla' }).click();
  await expect(istek.getByText('Sıfırdan büyük miktar yazın.')).toBeVisible();
  await foto(page, 'nereden-onay-hata', istek);
  await istek.getByRole('button', { name: 'Vazgeç' }).click();

  // Fason Nereye: çıkan adet önceden dolu, gerekçe istenmez; gövde sonraki fason adımına gider.
  await tablo.getByRole('button', { name: 'Nereye seç: OP 30' }).click();
  await page.getByRole('menuitem', { name: 'Dış · ORN Fason Kaplama (rota)' }).click();
  const fason = tablo.getByRole('group', { name: /OP 30 ORN Taşlama: Fasona gönder, .* → ORN Fason Kaplama/ });
  await expect(fason.getByLabel('Miktar (ad)')).toHaveValue('12');
  await expect(fason.getByLabel('Gerekçe (rota dışı)')).toHaveCount(0);
  // Onayla ve Vazgeç hücrenin içinde kalır; dar kartta (360'ta %130 yazı = 277 px) yan yana sığmazsa Vazgeç alt satıra iner, kesilmez.
  const hucreIcinde = async () => {
    const hucre = (await fason.locator('xpath=ancestor::td[1]').boundingBox())!;
    for (const ad of ['Onayla', 'Vazgeç']) {
      const k = (await fason.getByRole('button', { name: ad }).boundingBox())!;
      expect(k.x + k.width, `${ad} hücrenin sağ kenarını aşmaz (${String(page.viewportSize()!.width)} px)`).toBeLessThanOrEqual(hucre.x + hucre.width + 0.5);
    }
  };
  await hucreIcinde();
  const v = page.viewportSize()!;
  if (v.width >= 768) {
    const kutu = async (ad: string) => (await fason.getByRole('button', { name: ad }).boundingBox())!;
    const [onayla, vazgec] = [await kutu('Onayla'), await kutu('Vazgeç')];
    expect(Math.abs(onayla.y - vazgec.y), 'geniş ekranda Onayla ve Vazgeç aynı satırda').toBeLessThan(4);
  }
  if (v.width === 360) {
    await page.setViewportSize({ width: 277, height: 600 });
    await hucreIcinde();
    await page.setViewportSize(v);
  }
  await foto(page, 'fason-onay', fason);
  await fason.getByRole('button', { name: 'Onayla' }).click();
  await expect.poll(() => yollar.at(-1)?.yol).toBe('/api/adimli-emirler/7/is-emirleri/5/fason-gidis');
  expect(yollar.at(-1)!.govde).toEqual({ adet: 12 });
  // 5057: taşınamayan adet varken hücreden gönderim de "gönderildi" demez, uyarır.
  await expect(page.getByText('fasona gönderildi; 5 adet stoktan taşınamadı', { exact: false })).toBeVisible();
  await expect(page.getByText('Fasona gönderildi.', { exact: true })).toHaveCount(0);

  // Açık isteğin Geri al'ı isteği sürümüyle iptal eder.
  await tablo.getByRole('button', { name: 'Geri al: istek' }).click();
  await expect.poll(() => yollar.at(-1)?.yol).toBe('/api/stok/malzeme-istekleri/61/iptal-et');
  expect(yollar.at(-1)!.govde).toEqual({ surum: 4 });
  await expect(tablo.getByText('İstendi')).toHaveCount(0);
  await sayfaTasmaz(page);
});

test('Kayıtlar: stok.istek yetkisi olmayanda yer listesi açılır, öğeler "Yetkiniz yok" ile pasif', async ({ page, ac }) => {
  await page.route('**/api/oturum', async (r) => {
    const c = await r.fetch();
    const g = (await c.json()) as { kullanici: { islemler: string[] } };
    g.kullanici.islemler = g.kullanici.islemler.filter((i) => i !== 'stok.istek');
    return r.fulfill({ response: c, json: g });
  });
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap([AKIS_SATIRI] as unknown as typeof SATIRLAR) }));
  await page.route('**/api/akis/uretim-akisi/yerler?*', (r) => r.fulfill({ json: yerCevabi(new URL(r.request().url()).searchParams.get('yon') ?? '') }));
  await ac('/uretim-emirleri/kayitlar');
  const tablo = page.getByRole('table', { name: 'Üretim kayıtları' });
  await tablo.getByRole('button', { name: 'Nereye seç: OP 20' }).click();
  const oge = page.getByRole('menuitem', { name: /ORN İst B/ });
  await expect(oge).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByRole('menu').getByText('Yetkiniz yok').first()).toBeVisible();
  await foto(page, 'yetkisiz', page.getByRole('menu'));
});

// Test bakışı D6: fason yetkisizde fason öğesi kendi nedeniyle pasif; girdisi istasyonda olmayan satır "İstasyonda yok" der.
test('Kayıtlar: fason yetkisizde fason öğesi pasif, girdisi olmayan satır "İstasyonda yok"', async ({ page, ac }) => {
  await page.route('**/api/oturum', async (r) => {
    const c = await r.fetch();
    const g = (await c.json()) as { kullanici: { islemler: string[] } };
    g.kullanici.islemler = g.kullanici.islemler.filter((i) => i !== 'uretim-emirleri.fason');
    return r.fulfill({ response: c, json: g });
  });
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap([{ ...AKIS_SATIRI, nereden: null }] as unknown as typeof SATIRLAR) }));
  await page.route('**/api/akis/uretim-akisi/yerler?*', (r) => r.fulfill({ json: {
    yerler: [
      { tur: 'fason', ad: 'ORN Fason Kaplama', konumId: null, istasyonId: null, firmaId: 8, rota: true, serbest: null, pasif: null },
      { tur: 'istasyon', ad: 'ORN İst B', konumId: 21, istasyonId: 4, firmaId: null, rota: false, serbest: null, pasif: null },
    ],
    onay: { malzemeId: 71, statuId: 9, istasyonId: 3, kaynakKonumId: 20, serbest: '12', fasonIsEmriId: 5 },
  } }));
  await page.route('**/api/adimli-emirler/elle-hareket/secenekler', (r) => r.fulfill({ json: SECENEKLER }));
  await ac('/uretim-emirleri/kayitlar');
  const tablo = page.getByRole('table', { name: 'Üretim kayıtları' });
  await expect(tablo.getByText('İstasyonda yok')).toBeVisible();

  await tablo.getByRole('button', { name: 'Nereye seç: OP 20' }).click();
  await expect(page.getByRole('menuitem', { name: /ORN Fason Kaplama/ })).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByRole('menu').getByText('Fasona gönderme yetkiniz yok')).toBeVisible();
  await expect(page.getByRole('menuitem', { name: /ORN İst B/ }), 'iç yer stok.istek ile seçilir').not.toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Escape');

});

// 4248 G6: 4213 kural geçişi izi "Engel aşıldı" satırıdır: uyarı tonunda sonuç, Neden'de kural, kip, gerekçe ve engelin metni;
// geçtiği başlatmanın hemen altında.
test('Kayıtlar: aşılan engel "Engel aşıldı" sonucuyla, kural ve gerekçe Neden\'de, başlatmanın altında; sayfa taşmaz', async ({ page, ac }) => {
  const adim = { id: 3, opNo: 20, ad: 'ORN Tornalama' };
  const ortak = { ...BOS, zaman: '2026-12-05T07:40:00Z', asama: 'uretim', emir: { id: 7, no: 'ORN-UE-7' }, parca: { no: 'ORN-PRC-1', ad: 'ORN Flanş' }, adim,
    istasyon: { id: 3, ad: 'ORN İst A' }, ureten: { id: 2, ad: 'ORN Operatör' }, kaynak: 'terminal' };
  const satirlar = [
    { ...ortak, id: 'k9', islem: 'Başlatıldı', sonuc: 'yazildi', baslangic: '2026-12-05T07:40:00Z' },
    { ...ortak, id: 'kg4', islem: 'Başlatma', sonuc: 'engel_asildi', makine: { id: 1, ad: 'ORN-TZG-1' },
      neden: 'Makine başka işe ayrılmış · Sorarak geçti · Gerekçe: ORN tezgah boş kaldı · ORN-TZG-1 ORN-UE-8 işine ayrılmış' },
    { ...ortak, id: 'kg5', zaman: '2026-12-05T07:20:00Z', islem: 'Katılma', sonuc: 'engel_asildi', adim: null, istasyon: null,
      neden: 'Kapsam dışı istasyon · Alışma kipi · ORN İst B kişinin kapsamında değil' },
  ];
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap(satirlar as unknown as typeof SATIRLAR) }));
  await ac('/uretim-emirleri/kayitlar');
  const tablo = page.getByRole('table', { name: 'Üretim kayıtları' });
  await expect(tablo.getByRole('row').filter({ hasText: 'Engel aşıldı' })).toHaveCount(2);
  await expect(tablo.getByText(/Gerekçe: ORN tezgah boş kaldı/)).toBeVisible();
  await expect(tablo.getByText(/Alışma kipi/)).toBeVisible();
  const ustte = await tablo.getByText('Başlatıldı').first().boundingBox();
  const altta = await tablo.getByText(/Sorarak geçti/).boundingBox();
  expect(ustte!.y, 'başlatma üstte, engel altında').toBeLessThan(altta!.y);
  await foto(page, 'g6-engel-sonuc', tablo.getByText('Engel aşıldı').filter({ visible: true }).first());
  await foto(page, 'g6-engel-asildi', tablo.getByText(/Sorarak geçti/));
  await sayfaTasmaz(page);
});

// 4275, 4471: elle üretim girişi engelleri Üretim kuralları tablosunun "Elle girişte" sütunundadır: engel başına Durdur / Uyarıyla geç
// (malzeme yok dahil, D2c), her zaman durduranlar notta. Yazma yapılmaz.
test('Kayıtlar 4275: Üretim kuralları tablosunda elle giriş hücreleri iki seçenek, malzeme yok dahil; sayfa taşmaz', async ({ page, ac }) => {
  await ac('/arkon/ayarlar');
  await page.evaluate(() => { window.localStorage.setItem('arkon:setTab', JSON.stringify('uretim')); });
  await page.reload();
  const k = page.locator('.tc-ay6-kart', { has: page.getByRole('heading', { name: 'Üretim kuralları' }) });
  await expect(k.getByRole('combobox', { name: /: Elle girişte$/ })).toHaveCount(12, { timeout: 20_000 });
  const ilk = k.getByRole('combobox', { name: 'İlk parça kararı beklerken bitirme: Elle girişte' });
  await expect(ilk.locator('option')).toHaveText(['Uyarıyla geç', 'Durdur']);
  // Kurulumda bütün ayarlı engeller Uyarıyla geç'tir (kullanıcı 08.12: "varsayılan durdur olmasın serbest olsun").
  await expect(ilk).toHaveValue('uyar');
  await expect(k.getByRole('combobox', { name: 'Malzeme istasyonda yok: Elle girişte' })).toHaveValue('uyar');
  await expect(k.getByRole('combobox', { name: 'Üretim, hammadde girişinden önce: Elle girişte' })).toHaveValue('uyar');
  await expect(k.getByText(/makinede elle girişin kapalı olması ve Hazırlık'ta elle "eksik" işareti her zaman durdurur/)).toBeVisible();
  await sayfaTasmaz(page);
});

// 4278: seçim başlıktan geri eşlenir; aynı adlı iki makine kodla ayrılır ve seçilen makine gövdede gider (ilk aynı adlıya dönmez).
test('Üretim ekle 4278: aynı adlı makineler kodla seçilir', async ({ page, ac }) => {
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap(SATIRLAR) }));
  await page.route('**/api/adimli-emirler/elle-hareket/secenekler', (r) => r.fulfill({ json: {
    ...SECENEKLER,
    emirler: [{ ...SECENEKLER.emirler[0]!, adimlar: [{ ...SECENEKLER.emirler[0]!.adimlar[0]!, makineler: [
      { id: 4, kod: 'ORN-TAŞ-1', ad: 'ORN Taşlama tezgahı' }, { id: 6, kod: 'ORN-TAŞ-2', ad: 'ORN Taşlama tezgahı' },
    ] }] }],
  } }));
  const govdeler: { makineId: number | null }[] = [];
  await page.route('**/api/adimli-emirler/7/elle-hareket', (r) => {
    govdeler.push(r.request().postDataJSON() as { makineId: number | null });
    return r.fulfill({ json: { hareketId: 1, uyari: null } });
  });
  await ac('/uretim-emirleri/kayitlar');
  const form = await uretimFormuAc(page);
  await uretimFormuDoldur(page, { ...UE7, saglam: '40', ureten: 'ORN Operatör' });
  // Atanmış makine (4) koduyla görünür; liste iki makineyi kodlarıyla ayırır.
  const makine = form.getByLabel('Makine', { exact: true });
  await expect(makine).toHaveValue('4');
  expect((await makine.locator('option').allInnerTexts()).map((x) => x.trim())).toEqual(['Operasyonun makinesi', 'ORN-TAŞ-1 ORN Taşlama tezgahı', 'ORN-TAŞ-2 ORN Taşlama tezgahı']);
  await makine.selectOption({ label: 'ORN-TAŞ-2 ORN Taşlama tezgahı' });
  await formuKaydet(page);
  await expect(page.getByText('Üretim girişi yazıldı.')).toBeVisible();
  expect(govdeler.map((g) => g.makineId)).toEqual([6]);
  await sayfaTasmaz(page);
});

// 5425: form 1280x800'de kaydırmadan bütün alanlarını gösterir; telefonda Emir ilk ekrandadır, Kaydet her zaman görünür.
test('Üretim ekle: 1280x800 kaydırmadan bütün alanlar; telefonda Emir ilk ekranda, Kaydet görünür', async ({ page, ac }) => {
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap(SATIRLAR) }));
  await page.route('**/api/adimli-emirler/elle-hareket/secenekler', (r) => r.fulfill({ json: SECENEKLER }));
  await ac('/uretim-emirleri/kayitlar');
  const form = await uretimFormuAc(page);
  await expect(form.getByRole('button', { name: 'Emir', exact: true })).toBeInViewport({ ratio: 1 });
  await uretimFormuDoldur(page, { ...UE7, hurda: '1' });
  await expect(form.getByRole('button', { name: 'Kaydet (1 eksik)' })).toBeInViewport({ ratio: 1 });
  await expect(form.getByRole('button', { name: 'Kaydet ve yeni' })).toBeInViewport({ ratio: 1 });
  await sayfaTasmaz(page);
  // Ezilen kutuda yazılan tarih ve seçilen neden okunmaz.
  for (const ad of ['Hurda nedeni', 'Başlangıç tarihi', 'Başlangıç saati', 'Bitiş tarihi', 'Bitiş saati']) {
    expect((await uretimAlani(page, ad).boundingBox())?.width, `${ad} kutusunun genişliği`).toBeGreaterThan(120);
  }
  if (page.viewportSize()!.width < 1280) return;
  for (const ad of ['Operasyon', 'Sağlam', 'Hurda', 'Hurda nedeni', 'Üreten', 'Makine', 'Başlangıç tarihi', 'Başlangıç saati', 'Bitiş tarihi', 'Bitiş saati']) {
    await expect(uretimAlani(page, ad), `${ad} kaydırmadan görünür`).toBeInViewport({ ratio: 1 });
  }
});

test('Kayıtlar 4394 D2: Emre göre "+" yalnız girilebilir emirde ve girilebilir adımda; bitmiş emirde ve operasyonunda yok', async ({ page, ac }) => {
  const satirlar = [
    { ...BOS, id: 'k5', zaman: '2026-12-05T06:30:00Z', asama: 'uretim', islem: 'Çalışma', sonuc: 'yazildi', emir: { id: 7, no: 'ORN-UE-7' },
      adim: { id: 31, opNo: 30, ad: 'ORN Taşlama' }, saglam: 5, hurda: 0 },
    { ...BOS, id: 'k6', zaman: '2026-12-05T06:20:00Z', asama: 'uretim', islem: 'Çalışma', sonuc: 'yazildi', emir: { id: 9, no: 'ORN-UE-9' },
      adim: { id: 91, opNo: 10, ad: 'ORN Kesim' }, saglam: 4, hurda: 0 },
    ...SATIRLAR,
  ];
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap(satirlar as typeof SATIRLAR) }));
  // ORN-UE-9 bitmiş: seçeneklerde yok. ORN-UE-7'nin OP 20'si bitmiş: adımlarında yok.
  await page.route('**/api/adimli-emirler/elle-hareket/secenekler', (r) => r.fulfill({ json: SECENEKLER }));
  await ac('/uretim-emirleri/kayitlar');
  if (page.viewportSize()!.width < 768) return;
  await page.getByRole('button', { name: 'Emre göre' }).click();
  const tablo = page.getByRole('table', { name: 'Üretim kayıtları' });
  await expect(tablo.getByRole('button', { name: 'ORN-UE-7 üretim ekle' })).toBeVisible();
  await expect(tablo.getByRole('button', { name: 'ORN-UE-7 OP 30 ORN Taşlama üretim ekle' })).toBeVisible();
  await expect(tablo.getByRole('button', { name: 'ORN-UE-7 OP 20 ORN Tornalama üretim ekle' })).toHaveCount(0);
  await expect(tablo.getByRole('button', { name: /^ORN-UE-9 .*üretim ekle$/ })).toHaveCount(0);
  await expect(tablo.getByText('ORN-UE-9', { exact: true }).first()).toBeVisible();
  await tablo.getByRole('button', { name: 'ORN-UE-7 üretim ekle' }).click();
  await expect(uretimFormu(page).getByRole('button', { name: 'Emir', exact: true })).toContainText('ORN-UE-7 · ORN Flanş · 50 adet');
});

// 4394 D3: fason ve dış kontrol adımı da Adım listesinde, türüyle. Dış kontrol satırı sayılmaz, Kalite Merkezi bağlantısını gösterir;
// fason satırı (4560) Giden, Sağlam ve Hurda yazar, önceki sayaçları ve Fason tamamla düğmesini gösterir.
const SECENEKLER_D3 = {
  emirler: [{ id: 7, no: 'ORN-UE-7', parca: 'ORN Flanş', adet: 40, siparis: null, adimlar: [
    { id: 32, opNo: 40, ad: 'ORN Kaplama', makineId: null, makineler: [], operatorIdleri: [2], giren: 40, girilen: 0, tur: 'fason',
      fason: { gonderilebilir: 40, gonderilen: 10, donen: 10 } },
    { id: 33, opNo: 50, ad: 'ORN Giriş kontrol', makineId: null, makineler: [], operatorIdleri: [2], giren: 0, girilen: 0, tur: 'dis-kontrol', fason: null },
  ] }],
  operatorler: [{ id: 2, ad: 'ORN Operatör' }],
  hurdaNedenleri: [{ id: 5, ad: 'ORN Çapak' }],
};

test('Üretim ekle: fason ve dış kontrol operasyonu formda işini gösterir, sayılmaz; fason tamamla aynı komutla', async ({ page, ac }) => {
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap(SATIRLAR) }));
  await page.route('**/api/adimli-emirler/elle-hareket/secenekler', (r) => r.fulfill({ json: SECENEKLER_D3 }));
  const komutlar: [string, unknown][] = [];
  await page.route('**/api/adimli-emirler/7/is-emirleri/32/*', async (r) => {
    komutlar.push([new URL(r.request().url()).pathname, r.request().postDataJSON()]);
    await new Promise((coz) => setTimeout(coz, 300));
    return r.fulfill({ json: { emir: null } });
  });
  await page.route('**/api/adimli-emirler/7/elle-hareket', (r) => { komutlar.push(['elle', null]); return r.fulfill({ json: { hareketId: 1, uyari: null } }); });
  await ac('/uretim-emirleri/kayitlar');
  const form = await uretimFormuAc(page);
  await uretimFormuDoldur(page, { emir: 'ORN-UE-7 · ORN Flanş · 40 adet' });
  const operasyon = uretimAlani(page, 'Operasyon');
  expect((await operasyon.locator('option').allInnerTexts()).map((x) => x.trim())).toEqual(['Seçin', 'OP 40 ORN Kaplama · fason', 'OP 50 ORN Giriş kontrol · dış kontrol']);
  await operasyon.selectOption({ label: 'OP 40 ORN Kaplama · fason' });
  await expect(page.getByRole('dialog', { name: 'Fason hareketi ekle' })).toBeVisible();
  await expect(form.getByLabel('Fason: Önceki giden 10, dönen 10, firmada 0, gönderilebilir 30')).toBeVisible();
  // 4560: fasonda giden, dönen sağlam ve hasarlı yazılır; kişi, makine ve saat yazılmaz.
  for (const ad of ['Fasona giden', 'Dönen sağlam', 'Dönen hasarlı']) await expect(form.getByLabel(ad, { exact: true })).toBeEnabled();
  for (const ad of ['Üreten', 'Makine', 'Başlangıç tarihi', 'Bitiş saati']) await expect(uretimAlani(page, ad)).toHaveCount(0);
  const ipucuKirpilmaz = async (metin: string) => {
    const i = form.locator('.tc-ua-ipucu').filter({ hasText: metin });
    expect(await i.evaluate((e) => Math.max(e.scrollWidth - e.clientWidth, e.getBoundingClientRect().right - e.closest('form')!.getBoundingClientRect().right)), `${metin} kırpılmaz`).toBeLessThanOrEqual(0);
  };
  await ipucuKirpilmaz('Önceki giden');
  const tamamla = form.getByRole('button', { name: 'Fason tamamla' });
  await tamamla.scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath('uretim-ekle-fason.png') });
  const ilkOlcu = page.viewportSize()!;
  if (ilkOlcu.width === 360) {
    await page.setViewportSize({ width: 277, height: ilkOlcu.height });
    await ipucuKirpilmaz('Önceki giden');
    expect(await tamamla.evaluate((e) => e.scrollWidth - e.clientWidth), 'Fason tamamla taşmaz').toBeLessThanOrEqual(0);
    await sayfaTasmaz(page);
    await page.setViewportSize(ilkOlcu);
  }
  await tamamla.click();
  await expect.poll(() => komutlar).toEqual([['/api/adimli-emirler/7/is-emirleri/32/fason-tamamla', null]]);
  // Dış kontrol: karar Kalite Merkezi'nde, bağlantıyla; kaydedecek alan yoktur.
  await operasyon.selectOption({ label: 'OP 50 ORN Giriş kontrol · dış kontrol' });
  await expect(form.getByText("Dış kontrol: burada sayılmaz, karar Kalite Merkezi'nde girilir.")).toBeVisible();
  await expect(form.getByRole('link', { name: 'Kalite Merkezi' })).toHaveAttribute('href', '/kalite-merkezi/giris');
  await expect(form.locator('[inputmode="numeric"]')).toHaveCount(0);
  await expect(form.getByRole('button', { name: 'Kaydet', exact: true })).toBeDisabled();
  await ipucuKirpilmaz('Dış kontrol: burada sayılmaz');
  await page.screenshot({ path: test.info().outputPath('uretim-ekle-dis-kontrol.png') });
  await sayfaTasmaz(page);
  expect(komutlar.filter(([y]) => y === 'elle')).toEqual([]);
});

// Test 2 (4394 D3): Fason tamamla sayaca göre pasif; yetkisi olmayanda pasif ve nedeni yazılı (KURGU).
const fasonAdimi = (id: number, opNo: number, ad: string, fason: { gonderilebilir: number; gonderilen: number; donen: number }) => (
  { id, opNo, ad, makineId: null, makineler: [], operatorIdleri: [2], giren: fason.gonderilebilir, girilen: 0, tur: 'fason', fason });
const SECENEKLER_D3_SAYAC = { ...SECENEKLER_D3, emirler: [{ ...SECENEKLER_D3.emirler[0]!, adimlar: [
  fasonAdimi(34, 41, 'ORN Kaplama A', { gonderilebilir: 40, gonderilen: 40, donen: 30 }),
  fasonAdimi(35, 42, 'ORN Kaplama B', { gonderilebilir: 40, gonderilen: 40, donen: 40 }),
] }] };

test('Üretim ekle: Fason tamamla dönen gönderilenden azken pasif, eşitken etkin; gönderilebilir 0 sayacı', async ({ page, ac }) => {
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap(SATIRLAR) }));
  await page.route('**/api/adimli-emirler/elle-hareket/secenekler', (r) => r.fulfill({ json: SECENEKLER_D3_SAYAC }));
  await ac('/uretim-emirleri/kayitlar');
  const form = await uretimFormuAc(page);
  await uretimFormuDoldur(page, { emir: 'ORN-UE-7 · ORN Flanş · 40 adet', operasyon: 'OP 41 ORN Kaplama A · fason' });
  await expect(form.getByLabel('Fason: Önceki giden 40, dönen 30, firmada 10, gönderilebilir 0')).toBeVisible();
  await expect(form.getByRole('button', { name: 'Fason tamamla' })).toBeDisabled();
  await uretimFormuDoldur(page, { operasyon: 'OP 42 ORN Kaplama B · fason' });
  await expect(form.getByLabel('Fason: Önceki giden 40, dönen 40, firmada 0, gönderilebilir 0')).toBeVisible();
  await expect(form.getByRole('button', { name: 'Fason tamamla' })).toBeEnabled();
  await expect(form.getByText('yetkiniz yok')).toHaveCount(0);
});

test('Üretim ekle: fason yetkisi olmayanda Giden yazılmaz ve Fason tamamla pasif, nedeni yazılı', async ({ page, ac }) => {
  await page.route('**/api/oturum', async (r) => {
    const c = await r.fetch();
    const g = (await c.json()) as { kullanici: { islemler: string[] } };
    g.kullanici.islemler = g.kullanici.islemler.filter((i) => i !== 'uretim-emirleri.fason');
    return r.fulfill({ response: c, json: g });
  });
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap(SATIRLAR) }));
  await page.route('**/api/adimli-emirler/elle-hareket/secenekler', (r) => r.fulfill({ json: SECENEKLER_D3 }));
  await ac('/uretim-emirleri/kayitlar');
  const form = await uretimFormuAc(page);
  await uretimFormuDoldur(page, { ...FASON });
  await expect(form.getByLabel('Fasona giden', { exact: true })).toBeDisabled();
  await expect(form.getByLabel('Dönen sağlam', { exact: true })).toBeEnabled();
  await expect(form.getByRole('button', { name: 'Fason tamamla' })).toBeDisabled();
  await expect(form.getByText('Fasona gönderme ve fason tamamlama yetkiniz yok.')).toBeVisible();
});

// 4394 D4 (madde 11): fason dönüşü "Üretim ekle" formundan, Mal kabul'deki komutla (POST /stok/mal-kabul, hizmet satırı ve fasonIsi).
const SECENEKLER_D4 = { ...SECENEKLER_D3, emirler: [{ ...SECENEKLER_D3.emirler[0]!, adimlar: [
  fasonAdimi(32, 40, 'ORN Kaplama', { gonderilebilir: 40, gonderilen: 10, donen: 2 }),
] }] };
const hizmetSatiri = (id: number, isEmriId: number) => ({
  id, siparisNo: `ORN-SA-${String(id)}`, talepNo: 'ORN-T-1', tedarikciAdi: 'ORN Kaplamacı', malzemeId: 90, malzemeTur: 'hizmet', kalemAdi: 'ORN Kaplama hizmeti',
  miktar: '10', kalanMiktar: '8', birim: 'adet', isEmriId,
});
const fasonIsiCevabi = (donen: number) => ({ isler: [{
  isEmriId: 32, emirNo: 'ORN-UE-7', opNo: 40, adim: 'ORN Kaplama', gonderilen: 10, donen, hurda: 0,
  donenKart: { malzemeId: 77, kod: 'ORN-YM-1', ad: 'ORN Flanş kaplı', birim: 'adet' }, statulu: false, donusYolu: 'gkk',
}] });
// 4827: firmada görünenden çok dönen yazmadan sorulur; onayda yalnız dönüş gider (gidiş yazılmıştır), aynı istek kimliğiyle.
test('Üretim ekle 4827: firmada görünenden çok dönen önceden sorulur; Adedi düzelt formu korur, onayda yalnız dönüş gider', async ({ page, ac }) => {
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap(SATIRLAR) }));
  await page.route('**/api/adimli-emirler/elle-hareket/secenekler', (r) => r.fulfill({ json: SECENEKLER_D4 }));
  await page.route('**/api/stok/acik-siparis-satirlari', (r) => r.fulfill({ json: { satirlar: [hizmetSatiri(501, 32), hizmetSatiri(502, 99)] } }));
  await page.route('**/api/stok/fason-isleri?*', (r) => r.fulfill({ json: fasonIsiCevabi(2) }));
  const komutlar: [string, unknown, string | undefined][] = [];
  await page.route('**/api/adimli-emirler/7/is-emirleri/32/fason-gidis', (r) => {
    komutlar.push(['gidis', r.request().postDataJSON(), r.request().headers()['istek-kimligi']]);
    return r.fulfill({ json: { emir: null, hareketId: 1, tasinamayan: 0 } });
  });
  const kalem = { satir: 0, isEmriId: 32, emirNo: 'ORN-UE-7', opNo: 40, firmaAd: 'ORN Kaplamacı', firmada: 13, girilen: 15, islenecek: 13, fazla: 2, tasinmamis: 0 };
  await page.route('**/api/stok/mal-kabul', (r) => {
    const g = r.request().postDataJSON() as { satirlar: { fasonIsi: { fazlaBildirimi?: number } }[] };
    komutlar.push(['donus', g, r.request().headers()['istek-kimligi']]);
    return g.satirlar[0]!.fasonIsi.fazlaBildirimi === 2 ? r.fulfill({ json: { hareketIdler: [9], fasonFazlalari: [kalem] } })
      : r.fulfill({ status: 409, json: { kod: 'ONAY_GEREKLI', mesaj: 'ORN-UE-7 OP 40: firmada 13 adet görünüyor, 15 girdiniz. 2 adet fazla. İşlenecek: 13.', ayrinti: { fasonFazlasi: [kalem] } } });
  });
  await ac('/uretim-emirleri/kayitlar');
  const form = await uretimFormuAc(page);
  await uretimFormuDoldur(page, { ...FASON, giden: '5', saglam: '15' });
  // Tek uygun satır (öbürü başka işin) kendiliğinden seçilir; seçim kutusu çıkmaz.
  await expect(page.getByRole('combobox', { name: /hizmet sipariş satırı/ })).toHaveCount(0);
  await formuKaydet(page);
  const p = page.getByRole('dialog', { name: 'Firmadakinden fazla girdiniz' });
  await expect(p.getByText('Gidiş yazıldı. Dönüş henüz kaydedilmedi.')).toBeVisible();
  await expect(p.getByText('Firmada 13 görünüyor, 15 girdiniz.')).toBeVisible();
  await expect(p.getByRole('button', { name: 'Adedi düzelt' })).toBeFocused();
  await sayfaTasmaz(page);
  await page.screenshot({ path: test.info().outputPath('uretim-akisi-fason-fazlasi.png') });
  await p.getByRole('button', { name: 'Adedi düzelt' }).click();
  await expect(p).toHaveCount(0);
  await expect(form.getByText(/Gidiş yazıldı, dönüş yazılmadı/)).toBeVisible();
  await formuKaydet(page);
  await p.getByRole('button', { name: '13 işle, 2 fazlayı bildir' }).click();
  await expect(page.getByText('ORN-UE-7 OP 40: 13 adet yazıldı, 2 fazla bildirildi.')).toBeVisible();
  const donus = (fasonIsi: object) => ({ tur: 'satin_alma', satirlar: [{ malzemeId: 77, miktar: '15', parti: null, siparisSatirId: 501, fasonIsi, ambalaj: null }] });
  expect(komutlar.map(([t, g]) => [t, g])).toEqual([['gidis', { adet: 5, engelOnayi: false }], ['donus', donus({ isEmriId: 32 })], ['donus', donus({ isEmriId: 32 })], ['donus', donus({ isEmriId: 32, fazlaBildirimi: 2 })]]);
  expect(new Set(komutlar.slice(1).map(([, , kimlik]) => kimlik)).size).toBe(1);
  expect(komutlar[0]![2]).not.toBe(komutlar[1]![2]);
});

test('Üretim ekle 4560: işin açık hizmet satırı yoksa dönüş siparişsiz yazılır ve bağ bekler (D3); çoksa formda seçilir', async ({ page, ac }) => {
  let satirlar = [hizmetSatiri(502, 99)];
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap(SATIRLAR) }));
  await page.route('**/api/adimli-emirler/elle-hareket/secenekler', (r) => r.fulfill({ json: SECENEKLER_D4 }));
  await page.route('**/api/stok/acik-siparis-satirlari', (r) => r.fulfill({ json: { satirlar } }));
  await page.route('**/api/stok/fason-isleri?*', (r) => r.fulfill({ json: fasonIsiCevabi(2) }));
  const govdeler: unknown[] = [];
  await page.route('**/api/stok/mal-kabul', (r) => { govdeler.push(r.request().postDataJSON()); return r.fulfill({ json: { hareketIdler: [9] } }); });
  await ac('/uretim-emirleri/kayitlar');
  const form = await uretimFormuAc(page);
  await uretimFormuDoldur(page, { ...FASON, saglam: '5' });
  await formuKaydet(page);
  await expect(page.getByText('ORN-UE-7: dönüş yazıldı; hizmet sipariş bağı bekliyor (Mal kabul).')).toBeVisible();
  expect(govdeler).toHaveLength(1);
  expect((govdeler[0] as { satirlar: Record<string, unknown>[] }).satirlar[0]).not.toHaveProperty('siparisSatirId');
  expect((govdeler[0] as { satirlar: { fasonIsi: { isEmriId: number } }[] }).satirlar[0]!.fasonIsi.isEmriId).toBeGreaterThan(0);
  govdeler.length = 0;
  // İki uygun satır: seçim zorunlu, ileti seçim kutusunda.
  satirlar = [hizmetSatiri(501, 32), hizmetSatiri(503, 32)];
  await page.reload();
  await uretimFormuAc(page);
  await uretimFormuDoldur(page, { ...FASON, saglam: '5' });
  const secim = form.getByRole('combobox', { name: /Dönüşün hizmet sipariş satırı/ });
  await expect(secim).toBeVisible();
  await formuKaydet(page);
  await expect(form.getByText('Hizmet sipariş satırını seçin')).toBeVisible();
  expect(govdeler, 'seçimsiz gönderilmez').toHaveLength(0);
  await secim.selectOption({ label: 'ORN-SA-503 · ORN Kaplamacı · kalan 8 adet' });
  await expect(form.getByText('Hizmet sipariş satırını seçin')).toHaveCount(0);
  await formuKaydet(page);
  await expect.poll(() => govdeler.length).toBe(1);
  expect((govdeler[0] as { satirlar: { siparisSatirId: number }[] }).satirlar[0]!.siparisSatirId).toBe(503);
});

test('Üretim ekle: Mal kabul ve fason dönüşü yetkisi olmayanda Sağlam/Hurda yazılmaz, nedeni yazılı; fason yetkisi de yoksa iki neden alt alta', async ({ page, ac }) => {
  let suzulen = ['stok.giris', 'stok.fason-donus'];
  await page.route('**/api/oturum', async (r) => {
    const c = await r.fetch();
    const g = (await c.json()) as { kullanici: { islemler: string[] } };
    g.kullanici.islemler = g.kullanici.islemler.filter((i) => !suzulen.includes(i));
    return r.fulfill({ response: c, json: g });
  });
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap(SATIRLAR) }));
  await page.route('**/api/adimli-emirler/elle-hareket/secenekler', (r) => r.fulfill({ json: SECENEKLER_D4 }));
  await ac('/uretim-emirleri/kayitlar');
  const form = await uretimFormuAc(page);
  await uretimFormuDoldur(page, { ...FASON });
  for (const ad of ['Dönen sağlam', 'Dönen hasarlı']) await expect(form.getByLabel(ad, { exact: true })).toBeDisabled();
  await expect(form.getByLabel('Fasona giden', { exact: true })).toBeEnabled();
  await expect(form.getByText('Fason dönüşü yazma yetkiniz yok', { exact: false })).toBeVisible();
  suzulen = [...suzulen, 'uretim-emirleri.fason'];
  await page.reload();
  await uretimFormuAc(page);
  await uretimFormuDoldur(page, { ...FASON });
  for (const ad of ['Fasona giden', 'Dönen sağlam', 'Dönen hasarlı']) await expect(form.getByLabel(ad, { exact: true })).toBeDisabled();
  await expect(form.getByRole('button', { name: 'Fason tamamla' })).toBeDisabled();
  await expect(form.getByText('Fasona gönderme ve fason tamamlama yetkiniz yok.')).toBeVisible();
  await form.getByText('Fason dönüşü yazma yetkiniz yok', { exact: false }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath('uretim-ekle-fason-yetkisiz.png') });
  const olcu = page.viewportSize()!;
  if (olcu.width === 360) {
    await page.setViewportSize({ width: 277, height: olcu.height });
    await form.getByText('Fason dönüşü yazma yetkiniz yok', { exact: false }).scrollIntoViewIfNeeded();
    await sayfaTasmaz(page);
    await page.setViewportSize(olcu);
  }
});

// 4401 D3: Başka yere taşı. Son taşımanın yanında menü; bugünkü yer listede yok. Seçilen yer satırda onaylanır (rota dışında gerekçe),
// tek istek son taşımayı geri alıp parçayı yeni yere gönderir; çift tık tek istek, istek kimliği gövdedeki kaynak kimliğiyle aynı.
test('Kayıtlar 4401 D3: Başka yere taşı menüsü bugünkü yeri listelemez; rota dışı gerekçe ister; çift tık tek istek', async ({ page, ac }) => {
  const ara1 = { tur: 'ara_alan', ad: 'ORN Ara 1', konumId: 30, istasyonId: null, firmaId: null, rota: false };
  const tasinmis = { ...AKIS_SATIRI, nereye: { ...ara1, islem: { tur: 'teslim', id: 5, durum: 'alindi', hareketId: 77 } } };
  let satir: Record<string, unknown> = tasinmis;
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap([satir] as unknown as typeof SATIRLAR) }));
  await page.route('**/api/akis/uretim-akisi/yerler?*', (r) => {
    const c = yerCevabi(new URL(r.request().url()).searchParams.get('yon') ?? '');
    return r.fulfill({ json: { ...c, yerler: [...c.yerler, { tur: 'ara_alan', ad: 'ORN Ara 2', konumId: 31, istasyonId: null, firmaId: null, rota: false, serbest: null, pasif: null }] } });
  });
  const istekler: { govde: Record<string, unknown>; kimlik: string | undefined }[] = [];
  await page.route('**/api/stok/hareketler/77/baska-yere', async (r) => {
    istekler.push({ govde: r.request().postDataJSON() as Record<string, unknown>, kimlik: r.request().headers()['istek-kimligi'] });
    await new Promise((s) => { setTimeout(s, 300); });
    satir = { ...AKIS_SATIRI, nereye: { tur: 'ara_alan', ad: 'ORN Ara 2', konumId: 31, istasyonId: null, firmaId: null, rota: false, islem: { tur: 'teslim', id: 6, durum: 'alindi', hareketId: 78 } } };
    return r.fulfill({ json: {} });
  });
  await ac('/uretim-emirleri/kayitlar');
  const tablo = page.getByRole('table', { name: 'Üretim kayıtları' });
  await expect(tablo.getByText('Taşındı')).toBeVisible();
  await expect(tablo.getByRole('button', { name: 'Geri al: taşıma' })).toBeVisible();
  await tablo.getByRole('button', { name: 'Başka yere taşı: OP 20' }).click();
  const menu = page.getByRole('menu');
  await expect(menu.getByRole('menuitem', { name: 'İstasyon · ORN İst B (rota)' })).toBeVisible();
  await expect(menu.getByRole('menuitem', { name: /ORN Ara 1/ })).toHaveCount(0);
  await foto(page, 'baska-liste', menu);
  await menu.getByRole('menuitem', { name: 'Ara alan · ORN Ara 2 · rota dışı, gerekçe ister' }).click();
  const onay = tablo.getByRole('group', { name: 'ORN-UE-7 · OP 20 ORN Tornalama: Başka yere taşı, ORN Ara 1 → ORN Ara 2' });
  await expect(onay.getByText('Son taşıma geri alınır, parçanın tamamı bu yere gider; ikisi tek işlemdir.')).toBeVisible();
  await expect(onay.getByLabel(/Miktar/)).toHaveCount(0);
  await onay.getByRole('button', { name: 'Onayla' }).click();
  await expect(onay.getByText('Rota dışı yere taşıyorsunuz; gerekçe yazın (en az 3 harf).')).toBeVisible();
  expect(istekler, 'gerekçesiz gönderilmez').toHaveLength(0);
  await onay.getByLabel('Gerekçe (rota dışı)').fill('ORN yanlış ara alan');
  await sayfaTasmaz(page);
  await foto(page, 'baska-yere', onay);
  await onay.getByRole('button', { name: 'Onayla' }).dblclick();
  await expect(page.getByText('Başka yere taşındı.')).toBeVisible();
  expect(istekler, 'çift tık tek istek').toHaveLength(1);
  expect(istekler[0]!.govde).toEqual({ hedef: { konumId: 31 }, gerekce: 'ORN yanlış ara alan', kaynakKimligi: istekler[0]!.kimlik });
  await expect(tablo.getByText('ORN Ara 2')).toBeVisible();
  // Rota içi yer gerekçe istemez.
  await tablo.getByRole('button', { name: 'Başka yere taşı: OP 20' }).click();
  await page.getByRole('menuitem', { name: 'İstasyon · ORN İst B (rota)' }).click();
  await expect(tablo.getByLabel('Gerekçe (rota dışı)')).toHaveCount(0);
  await tablo.getByRole('button', { name: 'Vazgeç' }).click();
  await expect(tablo.getByRole('group')).toHaveCount(0);
});

// 4500 D4 T30: Malzeme/Stok satırındaki Düzelt menüsü ve penceresi her genişlikte taşmadan açılır, Onayla görünür.
test('Kayıtlar 4500: stok satırında Düzelt menüsü ve pencere taşmaz; onay düğmesi görünür', async ({ page, ac }) => {
  const yer = (konumId: number, ad: string) => ({ tur: 'istasyon', ad, konumId, istasyonId: null, firmaId: null, rota: false, islem: null });
  const stok = { ...BOS, id: 'sh7', zaman: '2026-12-05T08:00:00Z', asama: 'stok', islem: 'Taşıma', sonuc: 'yazildi', emir: { id: 7, no: 'ORN-UE-7' },
    giren: { malzemeId: 3, ad: 'ORN-SARF', miktar: '4.000', birim: 'kg' }, nereden: yer(11, 'ORN depo'), nereye: yer(12, 'ORN ara alan'),
    stokDuzelt: { tur: 'hareket', id: 7, eylemler: ['nereye', 'nereden', 'miktar', 'geri_al'], engel: null, kapanisKilitli: false } };
  const govde = cevap([stok, ...SATIRLAR] as unknown as typeof SATIRLAR);
  govde.asamalar.stok = say(1, 0);
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: govde }));
  await page.route('**/api/stok/akis-duzelt/yerler?*', (r) => r.fulfill({ json: { yerler: [
    { konumId: 13, ad: 'ORN istasyon', tur: 'istasyon', serbest: '2.000', pasif: null },
  ] } }));
  await ac('/uretim-emirleri/kayitlar');

  const dugme = page.getByRole('button', { name: /^Düzelt: / });
  await expect(dugme).toBeVisible();
  await dugme.click();
  await expect(page.getByRole('menuitem', { name: "Nereye'yi düzelt" })).toBeVisible();
  await sayfaTasmaz(page);
  await page.getByRole('menuitem', { name: "Nereye'yi düzelt" }).click();
  const pencere = page.getByRole('dialog').last();
  await expect(pencere.getByLabel(/Doğru Nereye/)).toBeVisible();
  const tasi = pencere.getByRole('button', { name: 'Taşı' });
  await tasi.scrollIntoViewIfNeeded();
  await expect(tasi).toBeVisible();
  const kutu = await tasi.boundingBox();
  expect((kutu?.x ?? 0) + (kutu?.width ?? 0), 'onay düğmesi ekranda').toBeLessThanOrEqual(page.viewportSize()!.width);
  await sayfaTasmaz(page);
});

// 4560 (karar tur 1, kullanıcı yazısı 17.12): fasonda gidiş ve dönüş tek formda, tek Kaydet; bugünkü iki komut (fasona gönder,
// Mal kabul fason dönüşü). Dönüş reddedilirse gidiş yazılmış kalır, satır bunu söyler; ikinci Kaydet gidişi yeniden göndermez.
test('Üretim ekle 4560: fason gidişi ve dönüşü tek Kaydet; dönüş reddinde gidiş tekrar gitmez', async ({ page, ac }) => {
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap(SATIRLAR) }));
  await page.route('**/api/adimli-emirler/elle-hareket/secenekler', (r) => r.fulfill({ json: SECENEKLER_D4 }));
  await page.route('**/api/stok/acik-siparis-satirlari', (r) => r.fulfill({ json: { satirlar: [hizmetSatiri(71, 32), hizmetSatiri(72, 99)] } }));
  await page.route('**/api/stok/fason-isleri?*', (r) => r.fulfill({ json: fasonIsiCevabi(2) }));
  const komutlar: [string, unknown, string | undefined][] = [];
  await page.route('**/api/adimli-emirler/7/is-emirleri/32/fason-gidis', (r) => {
    komutlar.push(['gidis', r.request().postDataJSON(), r.request().headers()['istek-kimligi']]);
    return r.fulfill({ json: { emir: null, hareketId: 1, tasinamayan: 0 } });
  });
  let ret = true;
  await page.route('**/api/stok/mal-kabul', (r) => {
    komutlar.push(['donus', r.request().postDataJSON(), r.request().headers()['istek-kimligi']]);
    return ret ? r.fulfill({ status: 409, json: { kod: 'CAKISMA', mesaj: 'ORN dönüş reddedildi' } }) : r.fulfill({ json: { hareketler: [] } });
  });
  await ac('/uretim-emirleri/kayitlar');
  const form = await uretimFormuAc(page);
  await uretimFormuDoldur(page, { ...FASON });
  await expect(form.getByLabel('Fason: Önceki giden 10, dönen 2, firmada 8, gönderilebilir 30')).toBeVisible();
  await uretimFormuDoldur(page, { giden: '20', saglam: '25' });
  await formuKaydet(page);
  await expect(form.getByText('Gidiş yazıldı, dönüş yazılmadı: ORN dönüş reddedildi')).toBeVisible();
  await expect(form.getByLabel('Fasona giden', { exact: true }), 'yazılmış gidiş değiştirilemez').toBeDisabled();
  ret = false;
  await formuKaydet(page);
  await expect(uretimFormu(page)).toHaveCount(0);
  const donus = { tur: 'satin_alma', satirlar: [{ malzemeId: 77, miktar: '25', parti: null, siparisSatirId: 71, fasonIsi: { isEmriId: 32 }, ambalaj: null }] };
  expect(komutlar.map(([t, g]) => [t, g])).toEqual([['gidis', { adet: 20, engelOnayi: false }], ['donus', donus], ['donus', donus]]);
  // Dönüşün tekrarı aynı istek kimliğiyle (tekrar korumalı); gidişin kimliği ayrı.
  expect(komutlar[1]![2]).toBe(komutlar[2]![2]);
  expect(komutlar[0]![2]).not.toBe(komutlar[1]![2]);
  await sayfaTasmaz(page);
});

test('Üretim ekle 4820: fason dönüşü siparişi aşınca aynı pencere sorar; onaydan sonra yalnız dönüş gider', async ({ page, ac }) => {
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap(SATIRLAR) }));
  await page.route('**/api/adimli-emirler/elle-hareket/secenekler', (r) => r.fulfill({ json: SECENEKLER_D4 }));
  await page.route('**/api/stok/acik-siparis-satirlari', (r) => r.fulfill({ json: { satirlar: [hizmetSatiri(71, 32)] } }));
  await page.route('**/api/stok/fason-isleri?*', (r) => r.fulfill({ json: fasonIsiCevabi(2) }));
  let gidis = 0;
  await page.route('**/api/adimli-emirler/7/is-emirleri/32/fason-gidis', (r) => { gidis += 1; return r.fulfill({ json: { emir: null, hareketId: 1, tasinamayan: 0 } }); });
  const donusler: { asimOnayi?: unknown }[] = [];
  await page.route('**/api/stok/mal-kabul', (r) => {
    const g = r.request().postDataJSON() as (typeof donusler)[number];
    donusler.push(g);
    return g.asimOnayi !== undefined ? r.fulfill({ json: { hareketIdler: [9] } }) : r.fulfill({ status: 409, json: { kod: 'ONAY_GEREKLI', mesaj: 'Mal kabul onay bekliyor.', ayrinti: { kabulAsimi: [
      { siparisSatirId: 71, siparisNo: 'ORN-SA-71', kalemAdi: 'ORN Kaplama hizmeti', birim: 'adet', siparis: '10.0000', onceki: '2.0000', simdiki: '25.0000', fazla: '17.0000', tekrar: false }] } } });
  });
  await ac('/uretim-emirleri/kayitlar');
  const form = await uretimFormuAc(page);
  await uretimFormuDoldur(page, { ...FASON, giden: '20', saglam: '25' });
  await formuKaydet(page);
  const soru = page.getByRole('dialog', { name: 'Siparişten fazla mal kabul' });
  await expect(soru.getByText('17 adet')).toBeVisible();
  await expect(soru.getByText('Gidiş yazıldı. Bu mal kabul henüz kaydedilmedi.', { exact: false })).toBeVisible();
  await soru.getByRole('button', { name: 'Düzelt' }).click();
  await expect(soru).toHaveCount(0);
  await expect(form.getByText('Gidiş yazıldı, dönüş yazılmadı: Mal kabul onay bekliyor.')).toBeVisible();
  await formuKaydet(page);
  await soru.getByRole('button', { name: 'Yine de kaydet' }).click();
  await expect(page.getByText('Fason hareketi yazıldı.')).toBeVisible();
  await expect(soru).toHaveCount(0);
  expect(gidis).toBe(1);
  expect(donusler.map((g) => g.asimOnayi)).toEqual([undefined, undefined, [{ siparisSatirId: 71, fazla: '17.0000', tekrar: false }]]);
  await sayfaTasmaz(page);
});

test('Üretim ekle 4820: onaylı dönüşün cevabı yitirilirse yeniden kaydetmek aynı kimlikle aynı onayı gönderir, bir daha sormaz', async ({ page, ac }) => {
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap(SATIRLAR) }));
  await page.route('**/api/adimli-emirler/elle-hareket/secenekler', (r) => r.fulfill({ json: SECENEKLER_D4 }));
  await page.route('**/api/stok/acik-siparis-satirlari', (r) => r.fulfill({ json: { satirlar: [hizmetSatiri(71, 32)] } }));
  await page.route('**/api/stok/fason-isleri?*', (r) => r.fulfill({ json: fasonIsiCevabi(2) }));
  await page.route('**/api/adimli-emirler/7/is-emirleri/32/fason-gidis', (r) => r.fulfill({ json: { emir: null, hareketId: 1, tasinamayan: 0 } }));
  // İstemci yitirilen cevabı kendiliğinden de yineler; bağlantı kişi yeniden kaydedene kadar kopuktur.
  let kopuk = true;
  const donusler: { govde: { asimOnayi?: unknown }; kimlik: string | undefined }[] = [];
  await page.route('**/api/stok/mal-kabul', (r) => {
    donusler.push({ govde: r.request().postDataJSON() as (typeof donusler)[number]['govde'], kimlik: r.request().headers()['istek-kimligi'] });
    if (donusler.length > 1) return kopuk ? r.abort('failed') : r.fulfill({ json: { hareketIdler: [9] } });
    return r.fulfill({ status: 409, json: { kod: 'ONAY_GEREKLI', mesaj: 'Mal kabul onay bekliyor.', ayrinti: { kabulAsimi: [
      { siparisSatirId: 71, siparisNo: 'ORN-SA-71', kalemAdi: 'ORN Kaplama hizmeti', birim: 'adet', siparis: '10.0000', onceki: '2.0000', simdiki: '25.0000', fazla: '17.0000', tekrar: false }] } } });
  });
  await ac('/uretim-emirleri/kayitlar');
  await uretimFormuAc(page);
  await uretimFormuDoldur(page, { ...FASON, giden: '20', saglam: '25' });
  await formuKaydet(page);
  const soru = page.getByRole('dialog', { name: 'Siparişten fazla mal kabul' });
  await soru.getByRole('button', { name: 'Yine de kaydet' }).click();
  await expect(soru).toHaveCount(0);
  const kaydet = uretimFormu(page).getByRole('button', { name: 'Kaydet', exact: true });
  await expect(kaydet).toBeEnabled();
  const kopan = donusler.length;
  expect(kopan).toBeGreaterThan(1);
  kopuk = false;
  await kaydet.click();
  await expect(page.getByText('Fason hareketi yazıldı.')).toBeVisible();
  expect(donusler).toHaveLength(kopan + 1);
  expect(donusler[1]!.govde.asimOnayi).toEqual([{ siparisSatirId: 71, fazla: '17.0000', tekrar: false }]);
  for (const d of donusler.slice(2)) expect(d).toEqual(donusler[1]);
});

test('Üretim ekle 4827 ve 4820: iki soru art arda gelince ikinci onay ilkini düşürmez', async ({ page, ac }) => {
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap(SATIRLAR) }));
  await page.route('**/api/adimli-emirler/elle-hareket/secenekler', (r) => r.fulfill({ json: SECENEKLER_D4 }));
  await page.route('**/api/stok/acik-siparis-satirlari', (r) => r.fulfill({ json: { satirlar: [hizmetSatiri(71, 32)] } }));
  await page.route('**/api/stok/fason-isleri?*', (r) => r.fulfill({ json: fasonIsiCevabi(0) }));
  const kalem = { satir: 0, isEmriId: 32, emirNo: 'ORN-UE-7', opNo: 40, firmaAd: null, firmada: 10, girilen: 12, islenecek: 10, fazla: 2, tasinmamis: 0 };
  const onaylar: [number | undefined, string | undefined][] = [];
  await page.route('**/api/stok/mal-kabul', (r) => {
    const g = r.request().postDataJSON() as { satirlar: { fasonIsi: { fazlaBildirimi?: number } }[]; asimOnayi?: { fazla: string }[] };
    const fazla = g.satirlar[0]!.fasonIsi.fazlaBildirimi;
    onaylar.push([fazla, g.asimOnayi?.[0]?.fazla]);
    if (fazla === undefined) return r.fulfill({ status: 409, json: { kod: 'ONAY_GEREKLI', mesaj: 'ORN fason sorusu', ayrinti: { fasonFazlasi: [kalem] } } });
    if (g.asimOnayi === undefined) return r.fulfill({ status: 409, json: { kod: 'ONAY_GEREKLI', mesaj: 'ORN sipariş sorusu', ayrinti: { kabulAsimi: [
      { siparisSatirId: 71, siparisNo: 'ORN-SA-71', kalemAdi: 'ORN Kaplama hizmeti', birim: 'adet', siparis: '8.0000', onceki: '0.0000', simdiki: '10.0000', fazla: '2.0000', tekrar: false }] } } });
    return r.fulfill({ json: { hareketIdler: [9], fasonFazlalari: [kalem] } });
  });
  await ac('/uretim-emirleri/kayitlar');
  await uretimFormuAc(page);
  await uretimFormuDoldur(page, { ...FASON, saglam: '12' });
  await formuKaydet(page);
  await page.getByRole('dialog', { name: 'Firmadakinden fazla girdiniz' }).getByRole('button', { name: '10 işle, 2 fazlayı bildir' }).click();
  await page.getByRole('dialog', { name: 'Siparişten fazla mal kabul' }).getByRole('button', { name: 'Yine de kaydet' }).click();
  await expect(page.getByText('ORN-UE-7 OP 40: 10 adet yazıldı, 2 fazla bildirildi.')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(onaylar).toEqual([[undefined, undefined], [2, undefined], [2, '2.0000']]);
});

// 4560 D2 (karar 17.12 madde 3): gönderilebilir adedi aşan Giden hücrede hata değildir; sunucu Uyarıyla geç'te 409 elleEngelleri döner, satır
// engeli ve "Onaylayıp yaz"ı gösterir; onay aynı gidişi engelOnayi ile yeni istek kimliğiyle gönderir.
test('Üretim ekle 4560 D2: gönderilebilir aşımında form onay ister, Onaylayıp yaz engelOnayi ile yeni kimlikle gönderir', async ({ page, ac }) => {
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap(SATIRLAR) }));
  await page.route('**/api/adimli-emirler/elle-hareket/secenekler', (r) => r.fulfill({ json: SECENEKLER_D4 }));
  await page.route('**/api/stok/acik-siparis-satirlari', (r) => r.fulfill({ json: { satirlar: [hizmetSatiri(71, 32)] } }));
  const gidisler: [unknown, string | undefined][] = [];
  const metin = 'Önceki adımın sağlamı 30, daha önce giden 10; 1 adet önceki adımda sayılmadan fasona gider, istasyonda eksiye düşer.';
  await page.route('**/api/adimli-emirler/7/is-emirleri/32/fason-gidis', (r) => {
    const g = r.request().postDataJSON() as { engelOnayi?: boolean };
    gidisler.push([g, r.request().headers()['istek-kimligi']]);
    return g.engelOnayi === true
      ? r.fulfill({ json: { emir: null, hareketId: 1, tasinamayan: 0 } })
      : r.fulfill({ status: 409, json: { kod: 'CAKISMA', mesaj: 'Giriş 1 engeli uyarıyla geçecek; listeyi onaylayınca yazılır.', ayrinti: { elleEngelleri: [{ kod: 'fason-gidis-asimi', metin }] } } });
  });
  await ac('/uretim-emirleri/kayitlar');
  const form = await uretimFormuAc(page);
  await uretimFormuDoldur(page, { ...FASON, giden: '31' });
  await expect(form.getByText(/En çok \d+ gönderilebilir/)).toHaveCount(0);
  await formuKaydet(page);
  const engel = form.getByRole('list', { name: 'Uyarıyla geçilecek engeller' });
  await expect(engel).toContainText('Önceki adımda sayılmamış parça fasona gidiyor');
  await expect(engel).toContainText(metin);
  await sayfaTasmaz(page);
  await form.getByRole('button', { name: 'Onaylayıp yaz' }).click();
  await expect(uretimFormu(page)).toHaveCount(0);
  expect(gidisler.map(([g]) => g)).toEqual([{ adet: 31, engelOnayi: false }, { adet: 31, engelOnayi: true }]);
  expect(gidisler[0]![1]).not.toBe(gidisler[1]![1]);
});

// Test 4560 D1 tur 1: Hurda dönüş gövdesinde hasarAdet; gidişte taşınamayan uyarısı; iki uygun hizmet satırında seçimsiz Kaydet hiç istek göndermez.
test('Üretim ekle 4560: Hurda hasarAdet olarak gider, taşınamayan uyarısı; seçimsiz hizmet satırında Kaydet istek göndermez', async ({ page, ac }) => {
  let satirlar = [hizmetSatiri(501, 32), hizmetSatiri(503, 32)];
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap(SATIRLAR) }));
  await page.route('**/api/adimli-emirler/elle-hareket/secenekler', (r) => r.fulfill({ json: SECENEKLER_D4 }));
  await page.route('**/api/stok/acik-siparis-satirlari', (r) => r.fulfill({ json: { satirlar } }));
  await page.route('**/api/stok/fason-isleri?*', (r) => r.fulfill({ json: fasonIsiCevabi(2) }));
  const istekler: [string, unknown][] = [];
  await page.route('**/api/adimli-emirler/7/is-emirleri/32/fason-gidis', (r) => {
    istekler.push(['gidis', r.request().postDataJSON()]);
    return r.fulfill({ json: { emir: null, hareketId: 1, tasinamayan: 5 } });
  });
  await page.route('**/api/stok/mal-kabul', (r) => { istekler.push(['donus', r.request().postDataJSON()]); return r.fulfill({ json: { hareketIdler: [9] } }); });
  await ac('/uretim-emirleri/kayitlar');
  const form = uretimFormu(page);
  const doldur = async (giden: string, saglam: string, hurda: string) => {
    await uretimFormuAc(page);
    await uretimFormuDoldur(page, { ...FASON, giden, saglam, hurda });
  };
  await doldur('6', '3', '2');
  await formuKaydet(page);
  await expect(form.getByRole('button', { name: 'Kaydet (1 eksik)' })).toBeVisible();
  await expect(form.getByText('Hizmet sipariş satırını seçin')).toBeVisible();
  expect(istekler).toEqual([]);
  satirlar = [hizmetSatiri(501, 32)];
  await page.reload();
  await doldur('6', '3', '2');
  await formuKaydet(page);
  await expect(page.getByText('ORN-UE-7 fasona gönderildi; 5 adet stoktan taşınamadı', { exact: false })).toBeVisible();
  await expect.poll(() => istekler.length).toBe(2);
  expect(istekler).toEqual([
    ['gidis', { adet: 6, engelOnayi: false }],
    ['donus', { tur: 'satin_alma', satirlar: [{ malzemeId: 77, miktar: '3', parti: null, siparisSatirId: 501, fasonIsi: { isEmriId: 32, hasarAdet: 2 }, ambalaj: null }] }],
  ]);
});

// 4668 D1 (kabul 1, 3, 4, 5): firması seçilmemiş fason adımında Firma formda seçilir. Kayıtsız sipariş tedarikçisi adıyla yazılır, seçim
// boş kalır; işaretsiz tedarikçi aramada gelir ve onay kutusu olmadan Kaydet istek göndermez. Firma ve gidiş tek komutta gider.
const firmasizAdim = (siparis: { no: string; firmaId: number | null; tedarikciAdi: string | null } | null, id: number | null = null) => ({
  ...SECENEKLER_D3, emirler: [{ ...SECENEKLER_D3.emirler[0]!, adimlar: [
    { ...fasonAdimi(32, 40, 'ORN Kaplama', { gonderilebilir: 40, gonderilen: 0, donen: 0 }), fasonFirma: { id, ad: id === null ? null : 'ORN Fason Kaplama', siparis } },
  ] }],
});
const FASON_LISTESI = { firmalar: [{ id: 8, kod: 'ORN-F8', ad: 'ORN Fason Kaplama', fason: true }] };

test('Üretim ekle 4668: kayıtsız tedarikçi adıyla; işaretsiz tedarikçi aramada, onaysız Kaydet gitmez; firma gidişle tek komut', async ({ page, ac }) => {
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap(SATIRLAR) }));
  await page.route('**/api/adimli-emirler/elle-hareket/secenekler', (r) => r.fulfill({ json: firmasizAdim({ no: 'SP-ORN-1', firmaId: null, tedarikciAdi: 'ORN Kayıtsız' }) }));
  await page.route('**/api/stok/acik-siparis-satirlari', (r) => r.fulfill({ json: { satirlar: [] } }));
  await page.route('**/api/adimli-emirler/fason-firmalari*', (r) => r.fulfill({
    json: new URL(r.request().url()).searchParams.has('ara') ? { firmalar: [...FASON_LISTESI.firmalar, { id: 61, kod: null, ad: 'ORN Tedarik', fason: false }] } : FASON_LISTESI,
  }));
  const gidisler: unknown[] = [];
  await page.route('**/api/adimli-emirler/7/is-emirleri/32/fason-gidis', (r) => { gidisler.push(r.request().postDataJSON()); return r.fulfill({ json: { emir: null, hareketId: 1, tasinamayan: 0 } }); });
  await ac('/uretim-emirleri/kayitlar');
  const form = await uretimFormuAc(page);
  await uretimFormuDoldur(page, { ...FASON });
  await form.getByLabel('Fasona giden', { exact: true }).fill('5');
  await expect(form.getByText("SP-ORN-1 tedarikçisi 'ORN Kayıtsız' kayıtlı firma değil.")).toBeVisible();
  await expect(form.getByRole('button', { name: 'Firma', exact: true })).toContainText('Firma seçin');
  await formuKaydet(page);
  await expect(form.getByRole('alert').filter({ hasText: 'Firma seçin' })).toBeVisible();
  expect(gidisler).toEqual([]);
  await form.getByRole('button', { name: 'Firma', exact: true }).click();
  await page.getByRole('combobox', { name: 'Firma ara' }).fill('ORN Ted');
  await page.getByRole('option', { name: /ORN Tedarik/ }).click();
  await expect(form.getByText('Fason olarak işaretleme onayı gerekir')).toBeVisible();
  // Yalnız firma seçilmişken de kapatma sorar.
  await form.getByLabel('Fasona giden', { exact: true }).fill('');
  await form.getByRole('button', { name: 'Vazgeç' }).click();
  const soru = page.getByRole('dialog', { name: 'Kaydedilmemiş değişiklikler' });
  await soru.getByRole('button', { name: 'Vazgeç' }).click();
  await expect(soru).toHaveCount(0);
  await form.getByLabel('Fasona giden', { exact: true }).fill('5');
  await formuKaydet(page);
  expect(gidisler).toEqual([]);
  await sayfaTasmaz(page);
  await form.getByLabel('Fason olarak işaretle ve kullan').check();
  await formuKaydet(page);
  await expect(uretimFormu(page)).toHaveCount(0);
  expect(gidisler).toEqual([{ adet: 5, engelOnayi: false, firmaId: 61, fasonIsaretle: true }]);
});

test('Üretim ekle 4668: siparişin kayıtlı tedarikçisi öneri olarak seçili, farklı seçimde uyarı; dolu firma salt okunur', async ({ page, ac }) => {
  let secenek: unknown = firmasizAdim({ no: 'SP-ORN-2', firmaId: 8, tedarikciAdi: null });
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap(SATIRLAR) }));
  await page.route('**/api/adimli-emirler/elle-hareket/secenekler', (r) => r.fulfill({ json: secenek }));
  await page.route('**/api/stok/acik-siparis-satirlari', (r) => r.fulfill({ json: { satirlar: [] } }));
  await page.route('**/api/adimli-emirler/fason-firmalari*', (r) => r.fulfill({ json: { firmalar: [...FASON_LISTESI.firmalar, { id: 9, kod: 'ORN-F9', ad: 'ORN Fason Boya', fason: true }] } }));
  const gidisler: unknown[] = [];
  await page.route('**/api/adimli-emirler/7/is-emirleri/32/fason-gidis', (r) => { gidisler.push(r.request().postDataJSON()); return r.fulfill({ json: { emir: null, hareketId: 1, tasinamayan: 0 } }); });
  await ac('/uretim-emirleri/kayitlar');
  const form = await uretimFormuAc(page);
  await uretimFormuDoldur(page, { ...FASON });
  await form.getByLabel('Fasona giden', { exact: true }).fill('3');
  await expect(form.getByRole('button', { name: 'Firma', exact: true })).toContainText('ORN Fason Kaplama');
  await form.getByRole('button', { name: 'Firma', exact: true }).click();
  await page.getByRole('option', { name: /ORN Fason Boya/ }).click();
  await expect(form.getByText('Seçilen firma SP-ORN-2 tedarikçisinden farklı.')).toBeVisible();
  await formuKaydet(page);
  await expect(uretimFormu(page)).toHaveCount(0);
  expect(gidisler).toEqual([{ adet: 3, engelOnayi: false, firmaId: 9 }]);

  secenek = firmasizAdim(null, 8);
  await page.reload();
  await uretimFormuAc(page);
  await uretimFormuDoldur(page, { ...FASON });
  await form.getByLabel('Fasona giden', { exact: true }).fill('2');
  await expect(form.getByText('Firma: ORN Fason Kaplama')).toBeVisible();
  await expect(form.getByRole('button', { name: 'Firma', exact: true })).toHaveCount(0);
  await formuKaydet(page);
  await expect(uretimFormu(page)).toHaveCount(0);
  expect(gidisler.at(-1)).toEqual({ adet: 2, engelOnayi: false });
});

test('Üretim ekle: kayıt sürerken alanlar kilitlidir; sıradaki giriş eksik basamakla gitmez', async ({ page, ac }) => {
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap(SATIRLAR) }));
  await page.route('**/api/adimli-emirler/elle-hareket/secenekler', (r) => r.fulfill({ json: SECENEKLER }));
  const giden: { saglam: number }[] = [];
  let birak = () => { /* istek gelince dolar */ };
  await page.route('**/api/adimli-emirler/7/elle-hareket', async (r) => {
    giden.push(r.request().postDataJSON() as { saglam: number });
    if (giden.length === 1) await new Promise<void>((x) => { birak = x; });
    await r.fulfill({ json: { hareketId: 1, uyari: null } });
  });
  await ac('/uretim-emirleri/kayitlar');
  const form = await uretimFormuAc(page);
  await uretimFormuDoldur(page, { ...UE7, saglam: '40', ureten: 'ORN Operatör' });
  await form.getByRole('button', { name: 'Kaydet ve yeni' }).click();
  await expect.poll(() => giden.length).toBe(1);
  const saglam = form.getByLabel('Sağlam', { exact: true });
  await expect(form.locator('.tc-ozf-ana')).toHaveAttribute('inert', '');
  birak();
  await expect(saglam).toBeFocused();
  await page.keyboard.type('125');
  await formuKaydet(page);
  await expect.poll(() => giden.map((x) => x.saglam)).toEqual([40, 125]);
});
