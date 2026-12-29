import { readFileSync } from 'node:fs';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './ortak.ts';

// 4218 dilim 1 + 4219 D4: Üretim emirleri > Üretim akışı. Uç sahte cevapla denenir (sıralama ve süzme sunucu testinde);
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

test('Üretim akışı: ret etiketi sahibi gösterir, yalnız sorunlu sunucuya gider, satır yan pencerede açılır; sayfa taşmaz', async ({ page, ac }) => {
  const istekler: URLSearchParams[] = [];
  await page.route('**/api/akis/uretim-akisi?*', (r) => {
    const q = new URL(r.request().url()).searchParams;
    istekler.push(q);
    return r.fulfill({ json: cevap(q.get('sorunlu') === '1' ? SATIRLAR.filter((s) => s.sonuc === 'reddedildi') : SATIRLAR) });
  });
  await ac('/uretim-emirleri?gorunum=akis&akis=kayitlar');

  const tablo = page.getByRole('table', { name: 'Üretim akışı' });
  await expect(tablo.getByText('Reddedildi · sahip SmartES')).toBeVisible();
  await expect(tablo.getByText('Reddedildi', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Üretim 2, 1 sorunlu' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Kapanış 1, 1 sorunlu' })).toBeVisible();
  // Sonuç kaydırmadan görünür (1280'de tablo, dar ekranda kartın rozeti).
  const rozet = tablo.getByText('Reddedildi · sahip SmartES');
  const kap = await page.locator('.tc-tablo-kap').first().boundingBox();
  const kutu = await rozet.boundingBox();
  expect((kutu?.x ?? 0) + (kutu?.width ?? 0), 'sonuç görünür alanda').toBeLessThanOrEqual((kap?.x ?? 0) + (kap?.width ?? 0));
  await sayfaTasmaz(page);
  await page.screenshot({ path: test.info().outputPath('uretim-akisi.png'), fullPage: true });

  await page.getByLabel('Yalnız sorunlu (2)').check();
  await expect.poll(() => istekler.at(-1)?.get('sorunlu')).toBe('1');
  await expect(tablo.getByText('Çalışma')).toHaveCount(0);

  await tablo.getByText('Reddedildi · sahip SmartES').click();
  const yan = page.getByRole('dialog', { name: /SmartES kaydı · ORN-UE-7/ });
  await expect(yan).toBeVisible();
  await expect(yan.getByText('ORN bu emir SmartES üretimidir')).toBeVisible();
  await expect(yan.getByRole('link', { name: 'Emri aç' })).toHaveAttribute('href', '/uretim-emirleri/7');
  await sayfaTasmaz(page);
  await page.screenshot({ path: test.info().outputPath('uretim-akisi-yan.png'), fullPage: true });

  // Büyük yazıda (360 px'te %130) sahip bilgisi kırpılmaz ve sorunlu aşama çipi ekranda kalır (telefonda çipler sarar).
  await page.getByRole('button', { name: 'Kapat' }).click();
  await page.getByLabel('Yalnız sorunlu (2)').uncheck();
  // 277 px = 360 px'te %130 yazı (dar-tasma.spec.ts ile aynı ölçü).
  const ilk = page.viewportSize()!;
  if (ilk.width === 360) await page.setViewportSize({ width: 277, height: ilk.height });
  for (const metin of ['Reddedildi · sahip SmartES', 'Reddedildi']) {
    const r = tablo.getByText(metin, { exact: true });
    expect(await r.evaluate((e) => {
      const kap = e.closest('td') ?? e.parentElement!;
      return Math.max(e.scrollWidth - e.clientWidth, e.getBoundingClientRect().right - kap.getBoundingClientRect().right);
    }), `${metin} kırpılmaz`).toBeLessThanOrEqual(0);
  }
  const genislik = page.viewportSize()!.width;
  const cip = await page.getByRole('button', { name: 'Kapanış 1, 1 sorunlu' }).boundingBox();
  expect((cip?.x ?? 0) + (cip?.width ?? 0), 'sorunlu çip ekranda').toBeLessThanOrEqual(genislik);
  await sayfaTasmaz(page);
});

// 4248 E2: aynı tablonun iki görünümü. "Emre göre" emir > operasyon başlıklarıyla gruplar; emirde Biten = son operasyonun sağlamı,
// reddedilen satırın adedi toplanmaz; seçim sayfa yenilenince kalır; sayfa taşmaz.
// 4275: Başlangıç ve Bitiş isteğe bağlı: boş gider (null, giriş bugüne yazılır), yalnız tarih gün olarak gider; okunamayan işaretlenir.
test('Üretim akışı: saatsiz ve yalnız tarihli giriş; boş saat null, tarih gün olarak gider', async ({ page, ac }) => {
  await page.clock.setSystemTime(new Date('2026-12-06T15:00:00+03:00'));
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap(SATIRLAR) }));
  await page.route('**/api/adimli-emirler/elle-hareket/secenekler', (r) => r.fulfill({ json: SECENEKLER }));
  const govdeler: unknown[] = [];
  await page.route('**/api/adimli-emirler/7/elle-hareket', (r) => { govdeler.push(r.request().postDataJSON()); return r.fulfill({ json: { hareketId: 1, uyari: null } }); });
  await ac('/uretim-emirleri?gorunum=akis&akis=kayitlar');
  const doldur = async (bas: string, bit: string) => {
    await page.getByRole('button', { name: 'Üretim ekle' }).click();
    await expect(page.locator('.tc-tablo :is(select, input):focus')).toHaveCount(1);
    for (const [deger, tus] of [['ORN-UE-7 · ORN Flanş · 50 adet', 'Tab'], ['OP 30 ORN Taşlama', 'Tab'], ['40', 'Tab'], ['', 'Tab'], ['', 'Tab'], ['ORN Operatör', 'Tab'], [bas, 'Tab'], [bit, 'Enter']] as const) {
      await hucreYaz(page, deger, tus);
    }
  };
  await doldur('', '');
  await page.getByRole('button', { name: 'Kaydet (1)' }).click();
  await expect(page.getByText('1 üretim girişi yazıldı.')).toBeVisible();
  await doldur('', '05.12');
  await page.getByRole('button', { name: 'Kaydet (1)' }).click();
  await expect.poll(() => govdeler.length).toBe(2);
  const ortak = { isEmriId: 31, saglam: 40, hurda: 0, hurdaNedeniId: null, operatorId: 2, makineId: null, not: null };
  expect(govdeler).toEqual([{ ...ortak, baslangic: null, bitis: null }, { ...ortak, baslangic: null, bitis: '2026-12-05' }]);
  await doldur('', 'dün');
  await page.getByRole('button', { name: 'Kaydet (1)' }).click();
  await expect(page.getByText('1 hücre eksik; işaretli hücreleri doldurun.')).toBeVisible();
  expect(govdeler).toHaveLength(2);
});

test('Üretim akışı 4276: saatsiz elle sayım yalnız tarihle; süren adımın sayım satırında Başlangıç adımın başlama anı', async ({ page, ac }) => {
  const satirlar = [
    { ...BOS, id: 's8', zaman: '2026-12-05T20:59:59.999Z', asama: 'uretim', islem: 'Sağlam sayım', sonuc: 'yazildi', kaynak: 'elle', saatsiz: true,
      emir: { id: 7, no: 'ORN-UE-7' }, adim: { id: 3, opNo: 20, ad: 'ORN Tornalama' }, baslangic: '2026-12-04T05:15:00Z', saglam: 60 },
    { ...BOS, id: 's9', zaman: '2026-12-05T09:00:00Z', asama: 'uretim', islem: 'Sağlam sayım', sonuc: 'yazildi', kaynak: 'terminal',
      emir: { id: 7, no: 'ORN-UE-7' }, adim: { id: 3, opNo: 20, ad: 'ORN Tornalama' }, baslangic: '2026-12-04T05:15:00Z', saglam: 40 },
  ];
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap(satirlar as unknown as typeof SATIRLAR) }));
  await page.route('**/api/akis/uretim-akisi/csv?*', (r) => r.fulfill({ json: { satirlar } }));
  await ac('/uretim-emirleri?gorunum=akis&akis=kayitlar');
  const tablo = page.getByRole('table', { name: 'Üretim akışı' });
  const saatsiz = tablo.getByRole('row').filter({ hasText: '60' });
  await expect(saatsiz).toContainText('5 Ara 2026');
  await expect(saatsiz).not.toContainText('23:59');
  await expect(saatsiz).toContainText('4 Ara 2026 08:15');
  const suren = tablo.getByRole('row').filter({ hasText: '40' });
  await expect(suren).toContainText('4 Ara 2026 08:15');
  await expect(suren).toContainText('5 Ara 2026 12:00');
  // Telefonda kartta da görünür (süren adımın başlangıcı kartın satırıdır).
  await expect(suren.getByText('4 Ara 2026 08:15')).toBeVisible();
  // CSV ve ayrıntı da saatsiz satırı yalnız tarihle verir.
  const [indirme] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'CSV', exact: true }).click()]);
  const csv = readFileSync(await indirme.path(), 'utf8').split(/\r?\n/);
  expect(csv.find((l) => l.includes('"Elle"'))).toMatch(/^"5 Ara 2026";/);
  expect(csv.find((l) => l.includes('"Terminal"'))).toMatch(/^"5 Ara 2026 12:00";/);
  await saatsiz.getByText('Sağlam sayım').first().click();
  const yan = page.getByRole('dialog');
  await expect(yan).toContainText('5 Ara 2026');
  await expect(yan).not.toContainText('23:59');
});

// 4276-2: Zaman "Tümü" ve "Tarih aralığı" (iki tarih, tesis günü, iki uç dahil); hatalı aralık istenmez; sayım sınırı notu.
test('Üretim akışı 4276: Tümü ve tarih aralığı sunucuya gider, ters aralık istenmez; sayım sınırında not', async ({ page, ac }) => {
  const istekler: URLSearchParams[] = [];
  await page.route('**/api/akis/uretim-akisi?*', (r) => {
    const q = new URL(r.request().url()).searchParams;
    istekler.push(q);
    const c = cevap(SATIRLAR);
    return r.fulfill({ json: q.get('aralik') === 'tumu' ? { ...c, toplam: 10000, toplamSinirli: true } : c });
  });
  await ac('/uretim-emirleri?gorunum=akis&akis=kayitlar');
  const tablo = page.getByRole('table', { name: 'Üretim akışı' });
  await expect(tablo.getByText('Çalışma')).toBeVisible();
  const suz = page.locator('.tc-ua-suzgec');
  const zaman = suz.getByLabel('Zaman', { exact: true });
  const not = page.getByText(/sayım burada durdu/);
  await expect(not).toHaveCount(0);

  await zaman.selectOption('tumu');
  await expect.poll(() => istekler.at(-1)?.get('aralik')).toBe('tumu');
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
test('Üretim akışı 4276-3: arama ve sütun süzgeci sunucuya gider; CSV bütün eşleşenler, 413 iletisi', async ({ page, ac }) => {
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
  await ac('/uretim-emirleri?gorunum=akis&akis=kayitlar');
  const tablo = page.getByRole('table', { name: 'Üretim akışı' });
  await expect(tablo.getByText('Çalışma')).toBeVisible();

  await page.getByRole('searchbox', { name: 'Akışta ara' }).fill('ORN-UE');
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
    await page.getByRole('button', { name: 'İşlem sütunu' }).click();
    await expect(page.getByRole('searchbox', { name: 'İşlem süzgeci' }), 'sunucunun süzmediği sütunda süzgeç yok').toHaveCount(0);
    await page.keyboard.press('Escape');
  } else if (g < 768) {
    // 4284: telefonda başlık yoktur; süzgeç araç satırındaki pencerededir ve aynı sunucu süzgecine gider.
    await page.getByRole('button', { name: 'Süzgeç', exact: true }).click();
    const pencere = page.getByRole('dialog', { name: 'Sütun süzgeçleri' });
    await pencere.locator('summary > span:first-child', { hasText: /^Emir$/ }).click();
    await pencere.getByRole('searchbox', { name: 'Emir süzgeci' }).fill('ue-8');
    await expect.poll(() => istekler.at(-1)?.get('s_emir')).toBe('ue-8');
    await expect(pencere.getByRole('group', { name: 'Emir değerleri' })).toHaveCount(0);
    await pencere.getByRole('button', { name: 'Sonuçları göster' }).click();
    await expect(page.getByRole('button', { name: 'Süzgeç (1)' })).toBeVisible();
    await expect(page.getByRole('group', { name: 'Etkin sütun süzgeçleri' }).getByRole('button', { name: /^Emir süzgecini kaldır/ })).toBeVisible();
  }

  const [indirme] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'CSV', exact: true }).click()]);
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
  await page.getByRole('button', { name: 'CSV', exact: true }).click();
  await expect(page.getByText('ORN çok kayıt; aralığı ya da süzgeci daraltın.')).toBeVisible();
  await sayfaTasmaz(page);
});

test('Üretim akışı: Saat sırası / Emre göre, grup toplamları, seçim kalır', async ({ page, ac }) => {
  const satirlar = [
    ...SATIRLAR,
    { ...BOS, id: 'k4', zaman: '2026-12-05T06:30:00Z', asama: 'uretim', islem: 'Çalışma', sonuc: 'yazildi', emir: { id: 7, no: 'ORN-UE-7' },
      parca: { no: 'ORN-PRC-1', ad: 'ORN Flanş' }, adim: { id: 2, opNo: 10, ad: 'ORN Kesim' }, saglam: 15, hurda: 2 },
    { ...BOS, id: 'r5', zaman: '2026-12-05T06:20:00Z', asama: 'uretim', islem: 'Sağlam sayım', sonuc: 'reddedildi', emir: { id: 7, no: 'ORN-UE-7' },
      adim: { id: 3, opNo: 20, ad: 'ORN Tornalama' }, saglam: 9, hurda: 4 },
  ];
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap(satirlar as typeof SATIRLAR) }));
  await ac('/uretim-emirleri?gorunum=akis&akis=kayitlar');
  const tablo = page.getByRole('table', { name: 'Üretim akışı' });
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

// 4248 E1: "Üretim ekle" tabloya düzenlenir taslak satırı koyar; hücreler Tab ile gezilir, tek Kaydet sunucuya satır başına bir komut
// gönderir. Reddedilen taslak sunucunun iletisiyle tabloda kalır. Telefonda taslak varken yalnız taslak kartı görünür (giriş kipi).
// Açılır hücre (4270) tarayıcının seçim kutusudur: odaktaki kutuda başlıkla seçilir; yazılan hücreye klavyeyle yazılır.
const hucreYaz = async (page: Page, deger: string, tus: string): Promise<void> => {
  const kutu = page.locator('.tc-tablo select:focus');
  const girdi = page.locator('.tc-tablo input:focus');
  if (deger !== '') {
    if (await kutu.count() > 0) await kutu.selectOption({ label: deger });
    // 4394: emir hücresi yazılan girdidir (öneri listeli); var olan değer silinip yazılır.
    else if (await girdi.count() > 0) await girdi.fill(deger);
    else await page.keyboard.type(deger);
  }
  await page.keyboard.press(tus);
};
const SECENEKLER = {
  emirler: [{ id: 7, no: 'ORN-UE-7', parca: 'ORN Flanş', adet: 50, siparis: { no: 'SP-ORN-0007', satirNo: 1, adet: '120' }, adimlar: [
    { id: 31, opNo: 30, ad: 'ORN Taşlama', makineId: 4, makineler: [{ id: 4, kod: 'ORN-TAŞ-1', ad: 'ORN-TAŞ-1' }, { id: 6, kod: 'ORN-TAŞ-2', ad: 'ORN-TAŞ-2' }], operatorIdleri: [2], giren: 40, girilen: 8, tur: 'uretim', fason: null },
  ] }],
  operatorler: [{ id: 2, ad: 'ORN Operatör' }],
  hurdaNedenleri: [{ id: 5, ad: 'ORN Çapak' }],
};

test('Üretim akışı: Üretim ekle tabloda taslak satırı, Tab ile hücreler, Kaydet komutu; ret satırda kalır', async ({ page, ac }) => {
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
  await ac('/uretim-emirleri?gorunum=akis&akis=kayitlar');
  const tablo = page.getByRole('table', { name: 'Üretim akışı' });
  const telefon = page.viewportSize()!.width < 768;

  const doldur = async () => {
    await page.getByRole('button', { name: 'Üretim ekle' }).click();
    // Yeni satırın ilk hücresi açılıp odak alınca yazılır.
    await expect(page.locator('.tc-tablo :is(select, input):focus')).toHaveCount(1);
    for (const [deger, tus] of [['ORN-UE-7 · ORN Flanş · 50 adet', 'Tab'], ['OP 30 ORN Taşlama', 'Tab'], ['40', 'Tab'], ['2', 'Tab'], ['ORN Çapak', 'Tab'], ['ORN Operatör', 'Tab'], ['05.12 08:00', 'Tab'], ['05.12 10:30', 'Enter']] as const) {
      await hucreYaz(page, deger, tus);
    }
  };
  await doldur();
  await expect(tablo.getByText('Taslak', { exact: true })).toBeVisible();
  await expect(page.getByText('1 taslak', { exact: true })).toBeVisible();
  // Adım seçilince atanmış makinesi görünür; dokunulmazsa gövdede boş gider (sunucu atanmış makineyle başlatır).
  await expect(tablo.getByRole('button', { name: 'Yeni üretim Makine: ORN-TAŞ-1' })).toBeVisible();
  // 4394 (kart "b"): adetler taslak satırında kendi sütunlarında: siparişin satır miktarı, emir adedi ve adımın kalanı (giren - girilen).
  await expect(tablo.getByTitle('Sipariş SP-ORN-0007 / satır 1')).toHaveText('120');
  await expect(tablo.getByTitle('Giren 40 · girilen 8')).toHaveText('32');
  if (!telefon) {
    const adlar = (await tablo.getByRole('columnheader').allInnerTexts()).map((b) => b.trim());
    expect(adlar.indexOf('Kalan')).toBe(adlar.indexOf('Adım') + 1);
    expect(adlar.slice(adlar.indexOf('Hurda') + 1, adlar.indexOf('Hurda') + 3)).toEqual(['Sipariş adedi', 'Emir adedi']);
    const emirAdedi = adlar.indexOf('Emir adedi');
    await expect(tablo.locator('tbody tr').first().locator('td').nth(emirAdedi)).toHaveText('50');
  }
  // Giriş kipi: telefonda yalnız taslak kartı; geniş ekranda kayıtlar taslağın altında kalır.
  await expect(tablo.getByText('ORN bu emir SmartES üretimidir')).toHaveCount(telefon ? 0 : 1);
  // Kaydetmeden önce not (4275): giriş adımı başlatır, giren adede ulaşınca biter; saat boş ya da yalnız tarih olabilir.
  await expect(page.getByRole('note').filter({ hasText: 'Giriş adımı başlatır; adım giren adede ulaşınca biter.' })).toBeVisible();
  const kaydet = await page.getByRole('button', { name: 'Kaydet (1)' }).boundingBox();
  if (telefon) {
    // Telefonda Kaydet ile tablo seçenekleri aynı satırda; seçenekler tek başına alt satıra düşmez.
    const secenek = await page.getByLabel('Tablo seçenekleri', { exact: true }).locator('xpath=self::summary').boundingBox();
    expect(Math.abs(kaydet!.y + kaydet!.height / 2 - (secenek!.y + secenek!.height / 2))).toBeLessThan(4);
  } else {
    // Geniş ekranda giriş sütunları Sonuç'tan hemen sonra; aşama çipleri taslak denetimlerinin üstünde tam satır.
    const basliklar = (await tablo.getByRole('columnheader').allInnerTexts()).map((b) => b.trim());
    expect(basliklar.slice(0, 4)).toEqual(['Sonuç', 'Emir', 'Adım', 'Kalan']);
    const cipler = await page.getByRole('group', { name: 'Aşamaya göre süz' }).boundingBox();
    expect(kaydet!.y).toBeGreaterThanOrEqual(cipler!.y + cipler!.height);
  }
  await sayfaTasmaz(page);
  await page.screenshot({ path: test.info().outputPath('uretim-akisi-ekle.png'), fullPage: true });

  await page.getByRole('button', { name: 'Kaydet (1)' }).click();
  await expect(page.getByText('1 üretim girişi yazıldı.')).toBeVisible();
  const beklenen = await page.evaluate(() => [new Date(2026, 11, 5, 8, 0).toISOString(), new Date(2026, 11, 5, 10, 30).toISOString()]);
  expect(govdeler).toEqual([{
    isEmriId: 31, baslangic: beklenen[0], bitis: beklenen[1], saglam: 40, hurda: 2, hurdaNedeniId: 5, operatorId: 2, makineId: null, not: null,
  }]);
  await expect(tablo.getByText('Taslak', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Üretim ekle' })).toBeVisible();

  ret = true;
  await doldur();
  await page.getByRole('button', { name: 'Kaydet (1)' }).click();
  await expect(tablo.getByText('Yazılmadı', { exact: true })).toBeVisible();
  await expect(tablo.getByText('ORN bu adım terminalde açık')).toBeVisible();
  await sayfaTasmaz(page);
  await page.getByRole('button', { name: 'Vazgeç' }).click();
  await expect(tablo.getByText('Yazılmadı', { exact: true })).toHaveCount(0);
});

// 4269: elle giriş tekrar korumalı uca istek kimliğiyle gider. Kimlik taslağındır: sonucu bilinmeyen hatadan (ağ) sonra aynı taslak
// aynı kimlikle yeniden gider (sunucu ikinci kez yazmaz); hücre değişince ya da sunucu kesin reddedince yeni kimlik.
test('Üretim akışı: elle giriş istek kimliği taslağa bağlı; ağ hatasında korunur, değişiklikte ve kesin retten sonra yenilenir', async ({ page, ac }) => {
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
  await ac('/uretim-emirleri?gorunum=akis&akis=kayitlar');
  const tablo = page.getByRole('table', { name: 'Üretim akışı' });
  await page.getByRole('button', { name: 'Üretim ekle' }).click();
  await expect(page.locator('.tc-tablo :is(select, input):focus')).toHaveCount(1);
  for (const [deger, tus] of [['ORN-UE-7 · ORN Flanş · 50 adet', 'Tab'], ['OP 30 ORN Taşlama', 'Tab'], ['40', 'Tab'], ['', 'Tab'], ['', 'Tab'], ['ORN Operatör', 'Tab'], ['05.12 08:00', 'Tab'], ['05.12 10:30', 'Enter']] as const) {
    await hucreYaz(page, deger, tus);
  }
  const kaydetVeBekle = async (n: number) => {
    await page.getByRole('button', { name: 'Kaydet (1)' }).click();
    await expect.poll(() => kimlikler.length, { timeout: 15_000 }).toBe(n);
    await expect(page.getByRole('button', { name: 'Kaydet (1)' })).toBeEnabled();
  };

  // Ağ hatası: iç yeniden denemeler ve sonraki Kaydet aynı kimlikle.
  await kaydetVeBekle(3);
  await expect(tablo.getByText('Yazılmadı', { exact: true })).toBeVisible();
  await kaydetVeBekle(6);
  expect(kimlikler[0]).toMatch(/^[0-9a-f-]{36}$/);
  expect(new Set(kimlikler).size, 'ağ hatasından sonra kimlik korunur').toBe(1);

  // Hücre değişince yeni kimlik (aynı kimlikle başka gövde gitmez).
  await tablo.getByRole('button', { name: 'Yeni üretim Sağlam: 40' }).click();
  await page.keyboard.press('Backspace');
  await page.keyboard.type('1');
  await page.keyboard.press('Enter');
  kip = 'ret';
  await kaydetVeBekle(7);
  expect(kimlikler[6], 'taslak değişince yeni kimlik').not.toBe(kimlikler[0]);
  await expect(tablo.getByText('ORN bu adım terminalde açık')).toBeVisible();

  // Kesin retten sonra yeni kimlik.
  kip = 'tamam';
  await page.getByRole('button', { name: 'Kaydet (1)' }).click();
  await expect(page.getByText('1 üretim girişi yazıldı.')).toBeVisible();
  expect(kimlikler).toHaveLength(8);
  expect(kimlikler[7], 'kesin retten sonra yeni kimlik').not.toBe(kimlikler[6]);
});

// 4275 (kart madde 6): Uyarıyla geç'li engeller onaysız girişte 409 listesiyle gelir; taslak satırında "Onay bekliyor", engel adı ve
// metniyle liste ve "Onaylayıp yaz". Onay aynı gövdeyi engelOnayi ile, yeni istek kimliğiyle gönderir (Risk e5); yazılınca taslak çıkar.
// 4275 Test bakışı D2b: iki taslakta yalnız onaylanan taslak engelOnayi ile gider; öteki kendi listesiyle onay bekler (telefonda uyarı
// şeridi); onay bekleyen taslak düzenlenince liste düşer ve sonraki gönderim onaysızdır.
test('Üretim akışı 4275: iki taslakta yalnız onaylanan engelOnayi ile gider; düzenlenen taslağın listesi düşer', async ({ page, ac }) => {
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
  await ac('/uretim-emirleri?gorunum=akis&akis=kayitlar');
  const tablo = page.getByRole('table', { name: 'Üretim akışı' });
  const doldur = async (adet: string) => {
    await expect(page.locator('.tc-tablo :is(select, input):focus')).toHaveCount(1);
    for (const [deger, tus] of [['ORN-UE-7 · ORN Flanş · 50 adet', 'Tab'], ['OP 30 ORN Taşlama', 'Tab'], [adet, 'Tab'], ['', 'Tab'], ['', 'Tab'], ['ORN Operatör', 'Enter']] as const) {
      await hucreYaz(page, deger, tus);
    }
  };
  await page.getByRole('button', { name: 'Üretim ekle' }).click();
  await doldur('40');
  await page.getByRole('button', { name: 'Bir satır daha' }).click();
  await doldur('30');
  await page.getByRole('button', { name: 'Kaydet (2)' }).click();
  const liste = tablo.getByRole('list', { name: 'Uyarıyla geçilecek engeller' });
  await expect(liste).toHaveCount(1);
  // Yeni taslak listenin başındadır: önce o gönderilir.
  await expect(liste).toContainText('(30)');
  expect(gelen.map((g) => [g.saglam, g.engelOnayi]), 'ilk reddedilen taslakta durur').toEqual([[30, undefined]]);
  await tablo.getByRole('button', { name: 'Onaylayıp yaz' }).click();
  await expect(liste).toContainText('(40)');
  expect(gelen.map((g) => [g.saglam, g.engelOnayi]), 'yalnız onaylanan taslak onaylı gider').toEqual([[30, undefined], [30, true], [40, undefined]]);
  await expect(liste).toHaveCount(1);
  if ((page.viewportSize()?.width ?? 1280) < 600) {
    await expect(page.locator('[data-serit="uyari"]', { hasText: 'Onay bekliyor' }), 'onay bekleyen taslak uyarı şeridinde').toHaveCount(1);
  }
  await tablo.getByRole('button', { name: 'Yeni üretim Sağlam: 40' }).click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('31');
  await page.keyboard.press('Enter');
  await expect(liste, 'düzenlenen taslağın listesi düşer').toHaveCount(0);
  if ((page.viewportSize()?.width ?? 1280) < 600) {
    await expect(page.locator('[data-serit="uyari"]'), 'düzenlenen taslak onay şeridinden çıkar').toHaveCount(0);
  }
  await page.getByRole('button', { name: 'Kaydet (1)' }).click();
  await expect(liste).toContainText('(31)');
  expect(gelen.at(-1)?.engelOnayi, 'düzenlenen taslak onaysız gider').toBeUndefined();
});

test('Üretim akışı 4275: engel listesi taslak satırında onaylanır; onay engelOnayi ile yeni kimlikle gider; sayfa taşmaz', async ({ page, ac }) => {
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
  await ac('/uretim-emirleri?gorunum=akis&akis=kayitlar');
  const tablo = page.getByRole('table', { name: 'Üretim akışı' });
  await page.getByRole('button', { name: 'Üretim ekle' }).click();
  await expect(page.locator('.tc-tablo :is(select, input):focus')).toHaveCount(1);
  for (const [deger, tus] of [['ORN-UE-7 · ORN Flanş · 50 adet', 'Tab'], ['OP 30 ORN Taşlama', 'Tab'], ['40', 'Tab'], ['', 'Tab'], ['', 'Tab'], ['ORN Operatör', 'Tab'], ['05.12 08:00', 'Tab'], ['05.12 10:30', 'Enter']] as const) {
    await hucreYaz(page, deger, tus);
  }
  await page.getByRole('button', { name: 'Kaydet (1)' }).click();
  const liste = tablo.getByRole('list', { name: 'Uyarıyla geçilecek engeller' });
  await expect(liste.getByRole('listitem')).toHaveText([
    'Makine o saatte dolu ORN-TAŞ-1 girilen aralıkta başka bir işte çalışıyor: ORN-UE-9.', 'Yetkinlik yok ORN istasyon yetkinliği yok.',
  ]);
  await expect(tablo.getByText('Onay bekliyor', { exact: true })).toBeVisible();
  expect(gelen).toHaveLength(1);
  expect(gelen[0]!.govde.engelOnayi, 'ilk gönderim onaysız').toBeUndefined();
  // Engel metni, tablo başa kaydırılmışken kaydırma kabının görünen alanında biter (Arayüz 2: 768'de sağ kenarda kesikti).
  const asim = await liste.evaluate((e) => {
    let k = e.parentElement;
    while (k !== null && !(k.scrollWidth > k.clientWidth && getComputedStyle(k).overflowX !== 'visible')) k = k.parentElement;
    if (k !== null) k.scrollLeft = 0;
    const sag = k === null ? document.documentElement.clientWidth : k.getBoundingClientRect().left + k.clientWidth;
    return e.getBoundingClientRect().right - sag;
  });
  expect(asim, 'engel metni yatay kaydırmadan okunur').toBeLessThanOrEqual(1);
  await sayfaTasmaz(page);
  await tablo.getByRole('button', { name: 'Onaylayıp yaz' }).click();
  await expect(page.getByText('1 üretim girişi yazıldı.')).toBeVisible();
  expect(gelen).toHaveLength(2);
  expect(gelen[1]!.govde.engelOnayi).toBe(true);
  const { engelOnayi: _o, ...onayli } = gelen[1]!.govde;
  expect(onayli, 'onay aynı girişi gönderir').toEqual(gelen[0]!.govde);
  expect(gelen[1]!.kimlik, 'onaylı gönderim yeni istek kimliğiyle').not.toBe(gelen[0]!.kimlik);
  await expect(liste).toHaveCount(0);
});

// 4270: taslak satırının seçim hücreleri açılır liste gibi görünür (kutu ve ok) ve açılınca listenin tamamı gelir. Üreten adımın
// istasyonunda çalışabilen operatörlerdir; tek adımlı emirde adım, tek adaylı adımda Üreten kendiliğinden seçilir.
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

test('Üretim akışı: seçim hücreleri açılır liste; Üreten adıma uygun, tek aday kendiliğinden seçilir', async ({ page, ac }) => {
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap(SATIRLAR) }));
  await page.route('**/api/adimli-emirler/elle-hareket/secenekler', (r) => r.fulfill({ json: SECENEKLER_4270 }));
  await ac('/uretim-emirleri?gorunum=akis&akis=kayitlar');
  const tablo = page.getByRole('table', { name: 'Üretim akışı' });
  await page.getByRole('button', { name: 'Üretim ekle' }).click();
  const kutu = page.locator('.tc-tablo select:focus');
  const basliklar = async () => (await kutu.locator('option').allInnerTexts()).map((x) => x.trim());
  // 4394: emir yazarak aranır; öneri listesi bütün girilebilir emirleri başlıklarıyla taşır.
  const emirGirdisi = page.locator('.tc-tablo input:focus');
  await expect(emirGirdisi).toHaveCount(1);
  expect(await emirGirdisi.evaluate((g) => [...((g as HTMLInputElement).list?.options ?? [])].map((o) => o.value))).toEqual(['ORN-UE-7 · ORN Flanş · 10 adet', 'ORN-UE-8 · ORN Mil · 5 adet']);
  await hucreYaz(page, 'ORN-UE-8 · ORN Mil · 5 adet', 'Escape');
  await expect(emirGirdisi).toHaveCount(0);
  // Adım seçilmeden Üreten bütün operatörlerdir.
  await tablo.getByRole('button', { name: /^Yeni üretim Üreten:/ }).press('Enter');
  expect(await basliklar()).toEqual(['—', 'ORN Operatör', 'ORN Operatör İki', 'ORN Başka Merkez']);
  await page.keyboard.press('Escape');
  // Emir dışındaki dört seçim sütunu açılır liste; emir yazılan hücre.
  for (const ad of ['Adım', 'Makine', 'Üreten', 'Hurda nedeni']) {
    await expect(tablo.getByRole('button', { name: new RegExp(`^Yeni üretim ${ad}:`) })).toHaveAttribute('aria-haspopup', 'listbox');
  }
  await expect(tablo.getByRole('button', { name: /^Yeni üretim Emir:/ })).not.toHaveAttribute('aria-haspopup', 'listbox');
  await tablo.getByRole('button', { name: /^Yeni üretim Emir:/ }).press('Enter');
  await hucreYaz(page, 'ORN-UE-8 · ORN Mil · 5 adet', 'Tab');
  // İki adımlı emirde adım seçilmez; liste yalnız bu emrin adımları.
  await expect(kutu).toHaveCount(1);
  expect(await basliklar()).toEqual(['—', 'OP 10 ORN Tornalama', 'OP 20 ORN Frezeleme']);
  await hucreYaz(page, 'OP 20 ORN Frezeleme', 'Tab');
  // 4394: siparişsiz emir ve önceki adımı parça vermemiş adım adet sütunlarında yazıyla.
  await expect(tablo.getByText('Siparişsiz', { exact: true })).toBeVisible();
  await expect(tablo.getByText('Önceki adım parça vermedi', { exact: true })).toBeVisible();
  // 4394: adımdan sonra Tab Sağlam'a gelir (adetler emir ve adımın hemen ardında).
  await expect(page.locator('.tc-tablo textarea:focus')).toHaveAttribute('aria-label', /Sağlam/);
  await page.keyboard.press('Escape');
  // Makine: adımın istasyonundaki makineler.
  await tablo.getByRole('button', { name: /^Yeni üretim Makine:/ }).press('Enter');
  expect(await basliklar()).toEqual(['—', 'ORN-FRZ-1']);
  await page.keyboard.press('Escape');
  // Üreten: adımın tek adayı kendiliğinden seçili, liste yalnız o.
  await tablo.getByRole('button', { name: /^Yeni üretim Üreten:/ }).press('Enter');
  expect(await basliklar()).toEqual(['—', 'ORN Operatör İki']);
  await expect(kutu).toHaveValue('ORN Operatör İki');
  await page.keyboard.press('Escape');
  // Seçim hücresi kutulu ve oklu (açılır liste gibi); yazılan hücre öyle değil.
  const ureten = tablo.getByRole('button', { name: 'Yeni üretim Üreten: ORN Operatör İki' });
  await expect(ureten).toHaveAttribute('aria-haspopup', 'listbox');
  await expect(ureten.locator('svg')).toHaveCount(1);
  await expect(tablo.getByRole('button', { name: /^Yeni üretim Sağlam:/ })).not.toHaveAttribute('aria-haspopup', 'listbox');
  // Adım değişince listeden düşen Üreten bırakılır; iki adaylı adımda seçilmez.
  await tablo.getByRole('button', { name: /^Yeni üretim Adım:/ }).press('Enter');
  await hucreYaz(page, 'OP 10 ORN Tornalama', 'Enter');
  await expect(tablo.getByRole('button', { name: 'Yeni üretim Üreten: ORN Operatör İki' })).toBeVisible();
  await tablo.getByRole('button', { name: 'Yeni üretim Üreten: ORN Operatör İki' }).press('Enter');
  expect(await basliklar()).toEqual(['—', 'ORN Operatör', 'ORN Operatör İki']);
  await page.keyboard.press('Escape');
  // Elle seçilen makine emir değişince bırakılır.
  await tablo.getByRole('button', { name: /^Yeni üretim Makine:/ }).press('Enter');
  await hucreYaz(page, 'ORN-TRN-1', 'Enter');
  await expect(tablo.getByRole('button', { name: 'Yeni üretim Makine: ORN-TRN-1' })).toBeVisible();
  // Tek adımlı emirde adım ve tek adaylı Üreten kendiliğinden gelir.
  await tablo.getByRole('button', { name: /^Yeni üretim Emir:/ }).press('Enter');
  await hucreYaz(page, 'ORN-UE-7 · ORN Flanş · 10 adet', 'Enter');
  await expect(tablo.getByRole('button', { name: 'Yeni üretim Makine: boş' })).toBeVisible();
  await expect(tablo.getByRole('button', { name: 'Yeni üretim Adım: OP 30 ORN Taşlama' })).toBeVisible();
  await expect(tablo.getByRole('button', { name: 'Yeni üretim Üreten: ORN Operatör' })).toBeVisible();
  await sayfaTasmaz(page);
  await page.screenshot({ path: test.info().outputPath('uretim-akisi-acilir.png'), fullPage: true });
});

// 4248 E1 (madde 3 a): "Üretim ekle" yalnız uretim-emirleri.uretim-ekle işlemiyle görünür. Kalite akışı okur, giriş düğmesi yoktur;
// adım yazabilen planlama girer.
const uretimEkleGorunur = async ({ page, ac }: { page: Page; ac: (yol: string) => Promise<unknown> }, gorur: boolean): Promise<void> => {
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap(SATIRLAR) }));
  await ac('/uretim-emirleri?gorunum=akis&akis=kayitlar');
  await expect(page.getByRole('table', { name: 'Üretim akışı' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Üretim ekle' })).toHaveCount(gorur ? 1 : 0);
};
test.describe('Üretim akışı yetkisiz: kalite', () => {
  test.use({ hesap: 'ornek.kalite' });
  test('ornek.kalite için Üretim ekle görünmez', async ({ page, ac }) => { await uretimEkleGorunur({ page, ac }, false); });
});
test.describe('Üretim akışı yetkili: planlama', () => {
  test.use({ hesap: 'ornek.planlama' });
  test('ornek.planlama için Üretim ekle görünür', async ({ page, ac }) => { await uretimEkleGorunur({ page, ac }, true); });
});

// Test 4276-3 maddeleri 2-5: süzgeç ya da arama değişince sayfa 1; üst aramanın metni tablo aramasına ve isteğe gider;
// Emre göre açıkken CSV emre göre sıralı; kayıt yokken CSV düğmesi pasif.
test('Üretim akışı 4276-3b: arama sayfa 1e döner, üst arama tabloya geçer, Emre göre CSV sıralı, boş listede CSV pasif', async ({ page, ac }) => {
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
  await ac('/uretim-emirleri?gorunum=akis&akis=kayitlar&ara=ORN-UE');
  const arama = page.getByRole('searchbox', { name: 'Akışta ara' });
  await expect(arama, 'üst aramanın metni tablo aramasında').toHaveValue('ORN-UE');
  await expect.poll(() => istekler.at(-1)?.get('ara')).toBe('ORN-UE');
  // Sayfa açıkken adres değişince (genel arama) tablo araması da değişir.
  await page.evaluate(() => { history.pushState({}, '', '/uretim-emirleri?gorunum=akis&akis=kayitlar&ara=ORN-UE-9'); dispatchEvent(new PopStateEvent('popstate')); });
  await expect(arama).toHaveValue('ORN-UE-9');
  await expect.poll(() => istekler.at(-1)?.get('ara')).toBe('ORN-UE-9');

  await page.getByRole('button', { name: 'Sonraki sayfa' }).first().click();
  await expect.poll(() => istekler.at(-1)?.get('sayfa')).toBe('2');
  await arama.fill('ORN-UE-7');
  await expect.poll(() => istekler.at(-1)?.get('ara')).toBe('ORN-UE-7');
  expect(istekler.at(-1)?.get('sayfa'), 'arama değişince sayfa 1').toBe('1');

  await page.getByRole('button', { name: 'Emre göre' }).click();
  const [indirme] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'CSV', exact: true }).click()]);
  const csv = readFileSync(await indirme.path(), 'utf8').split(/\r?\n/).filter((l) => l !== '');
  const emirSutunu = csv[0]!.split(';').indexOf('"Emir"');
  expect(emirSutunu).toBeGreaterThan(-1);
  const emirler = csv.slice(1).map((l) => l.split(';')[emirSutunu]);
  expect(emirler, 'Emre göre: aynı emrin satırları bitişik').toEqual(['"ORN-UE-7"', '"ORN-UE-7"', '"ORN-UE-8"']);

  bos = true;
  await arama.fill('ORN-YOK');
  await expect.poll(() => istekler.at(-1)?.get('ara')).toBe('ORN-YOK');
  await expect(page.getByRole('button', { name: 'CSV', exact: true }), 'kayıt yokken CSV pasif').toBeDisabled();
});

// 4248 E1b: satırdaki Düzelt. Yazılmış elle sayımında yan pencerede Düzelt; düzeltme taslağı aynı tabloya gelir (türündeki adet ve
// zorunlu neden yazılır), aynı Kaydet sunucuya düzeltme komutu gönderir. Terminal sayımında düğme yalnız sayım düzeltme yetkisiyle.
const SAYIM = { ...BOS, id: 's12', zaman: '2026-12-05T07:40:00Z', asama: 'uretim', islem: 'Sağlam sayım', kaynak: 'elle', sonuc: 'yazildi',
  emir: { id: 7, no: 'ORN-UE-7' }, adim: { id: 3, opNo: 20, ad: 'ORN Tornalama' }, ureten: { id: 2, ad: 'ORN Operatör' }, saglam: 40 };
const TERMINAL_SAYIMI = { ...SAYIM, id: 's13', zaman: '2026-12-05T07:30:00Z', kaynak: 'terminal', saglam: 5 };

test('Üretim akışı: Düzelt satırda yerinde düzeltme taslağı, yeni adet ve zorunlu neden, Kaydet düzeltme komutu', async ({ page, ac }) => {
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap([SAYIM, TERMINAL_SAYIMI] as unknown as typeof SATIRLAR) }));
  await page.route('**/api/adimli-emirler/elle-duzeltme/12', (r) => r.fulfill({
    json: { sayimId: 12, emirId: 7, tur: 'saglam', adet: 40, hurdaNedeniId: null, engel: null, hurdaNedenleri: [] },
  }));
  const govdeler: unknown[] = [];
  await page.route('**/api/adimli-emirler/7/elle-duzeltme', (r) => {
    govdeler.push(r.request().postDataJSON());
    return r.fulfill({ json: { hareketId: 9, uyari: null } });
  });
  await ac('/uretim-emirleri?gorunum=akis&akis=kayitlar');
  const tablo = page.getByRole('table', { name: 'Üretim akışı' });
  // Düzelt satırın kendisinde, adedin yanında; basınca satır yerinde düzeltme taslağına döner (yan pencere açılmaz).
  // Telefon kartında adet sütunu yok: düzeltilecek adet Düzelt'in yanında.
  if (page.viewportSize()!.width < 768) await expect(tablo.getByText('Sağlam 40', { exact: true })).toBeVisible();
  await tablo.getByRole('button', { name: 'Düzelt: 5 Ara 2026 10:40 Sağlam' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(tablo.locator('.tc-rozet').filter({ hasText: /^Düzelt$/ })).toBeVisible();
  await expect(tablo.getByRole('button', { name: /^Düzelt: 5 Ara 2026 10:40/ })).toHaveCount(0);
  // Taslak düzeltilen kaydı ve eski adedi gösterir.
  await expect(tablo.getByText('5 Ara 2026 10:40 · eski sağlam 40')).toBeVisible();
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
  await ac('/uretim-emirleri?gorunum=akis&akis=kayitlar');
  const tablo = page.getByRole('table', { name: 'Üretim akışı' });
  await expect(tablo.getByText('5 Ara 2026 10:40').first()).toBeVisible();
  for (const [zaman, gorur] of [['5 Ara 2026 10:40', elle], ['5 Ara 2026 10:30', terminal]] as const) {
    await expect(tablo.getByRole('button', { name: `Düzelt: ${zaman} Sağlam` })).toHaveCount(gorur ? 1 : 0);
    // 4401: Diğer düzeltmeler (Nötrle) Düzelt'le aynı koşulda görünür.
    await expect(tablo.getByRole('button', { name: new RegExp(`^Diğer düzeltmeler: ${zaman} Sağlam`) })).toHaveCount(gorur ? 1 : 0);
  }
};
test.describe('Üretim akışı Düzelt yetkisiz: kalite', () => {
  test.use({ hesap: 'ornek.kalite' });
  test('ornek.kalite için Düzelt yok', async ({ page, ac }) => { await duzeltGorunur({ page, ac }, false, false); });
});
test.describe('Üretim akışı Düzelt: planlama terminal sayımını düzeltemez', () => {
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
    if (basaKaydir) await page.getByRole('table', { name: 'Üretim akışı' }).evaluate((e) => { for (let p = e.parentElement; p !== null; p = p.parentElement) p.scrollLeft = 0; });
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
  const tablo = page.getByRole('table', { name: 'Üretim akışı' });
  await tablo.getByRole('button', { name: /^Diğer düzeltmeler: 5 Ara 2026 10:40 Sağlam 40/ }).click();
  await page.getByRole('menuitem', { name: /Nötrle \(satırı sıfırla\)/ }).click();
  const pencere = page.getByRole('dialog', { name: 'Nötrle: ORN-UE-7 · OP 20' });
  await expect(pencere).toBeVisible();
  return { tablo, pencere };
};

test('Üretim akışı 4401: Nötrle menüden, neden zorunlu, çift tık tek istek; satır Geri alındı ve eski adet üstü çizili', async ({ page, ac }) => {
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
  await ac('/uretim-emirleri?gorunum=akis&akis=kayitlar');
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
  await expect(tablo.getByText('Geri alındı').first()).toBeVisible();
  await expect(tablo.getByText('Nötrlendi: ORN yanlış emre girilmiş')).toBeVisible();
  await expect(tablo.getByRole('button', { name: /^Düzelt: 5 Ara 2026 10:40/ })).toHaveCount(0);
  await expect(tablo.getByRole('button', { name: /^Diğer düzeltmeler/ })).toHaveCount(0);
  if (page.viewportSize()!.width >= 768) await expect(tablo.locator('s', { hasText: '40' })).toBeVisible();
  // Bildirim telefonda kartın üstüne biner: resimden önce kapatılır.
  await page.getByRole('button', { name: 'Bildirimi kapat' }).click();
  await resim4401(page, 'geri-alindi', tablo.getByText('Nötrlendi: ORN yanlış emre girilmiş'));
  await sayfaTasmaz(page);
});

test('Üretim akışı 4401: kapanış onaylıyken Nötrle pasif, neden bantta ve Kapanışı geri aç bağlantısı', async ({ page, ac }) => {
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap([SAYIM] as unknown as typeof SATIRLAR) }));
  await page.route('**/api/adimli-emirler/elle-duzeltme/12', (r) => r.fulfill({
    json: { sayimId: 12, emirId: 7, tur: 'saglam', adet: 40, hurdaNedeniId: null, kapanisKilitli: true, hurdaNedenleri: [],
      engel: 'Emrin kapanışı tamamlandı; kayıtları değişmez. Müdür gerekçeyle geri açabilir.' },
  }));
  const govdeler: unknown[] = [];
  await page.route('**/api/adimli-emirler/7/elle-duzeltme', (r) => { govdeler.push(r.request().postDataJSON()); return r.fulfill({ json: { hareketId: 9, uyari: null } }); });
  await ac('/uretim-emirleri?gorunum=akis&akis=kayitlar');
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

test('Üretim akışı 4401 D2: Kaydı düzelt önceki değerlerle dolu, yalnız kişi değişir; neden zorunlu, çift tık tek istek; engel onayı yeni kimlikle', async ({ page, ac }) => {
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
  await ac('/uretim-emirleri?gorunum=akis&akis=kayitlar');
  const tablo = page.getByRole('table', { name: 'Üretim akışı' });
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

test('Üretim akışı 4401 D2: başka emir seçilince adım sıfırlanır, doğru emrin adımı seçilir; adım bittiyse adım boş ve neden yazılı; kapanış onaylıysa form yok, neden ve bağlantı', async ({ page, ac }) => {
  let kapali = false;
  let bitti = false;
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap([SAYIM] as unknown as typeof SATIRLAR) }));
  await page.route('**/api/adimli-emirler/elle-duzeltme/12', (r) => r.fulfill({ json: kapali
    ? { ...BILGI_D2, kapanisKilitli: true, engel: 'Emrin kapanışı tamamlandı; kayıtları değişmez. Müdür gerekçeyle geri açabilir.' } : BILGI_D2 }));
  await page.route('**/api/adimli-emirler/elle-hareket/secenekler', (r) => r.fulfill({ json: bitti
    ? { ...SECENEKLER_D2, emirler: SECENEKLER_D2.emirler.map((e) => (e.id === 7 ? { ...e, adimlar: [] } : e)) } : SECENEKLER_D2 }));
  const govdeler: unknown[] = [];
  await page.route('**/api/adimli-emirler/7/elle-yeniden-yaz', (r) => { govdeler.push(r.request().postDataJSON()); return r.fulfill({ json: { hareketId: 21, uyari: null } }); });
  await ac('/uretim-emirleri?gorunum=akis&akis=kayitlar');
  const tablo = page.getByRole('table', { name: 'Üretim akışı' });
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

test('Üretim akışı: Nereye yer seçimi satırda onaylanır (bırakınca teslim, rota dışı gerekçe), sonra Geri al; Nereden depodan ister', async ({ page, ac }) => {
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
  await ac('/uretim-emirleri?gorunum=akis&akis=kayitlar');
  const tablo = page.getByRole('table', { name: 'Üretim akışı' });
  await expect(tablo.getByText('ORN-HM-1 6 kg')).toBeVisible();
  await expect(tablo.getByText('12 ad')).toBeVisible();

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

test('Üretim akışı: Nereden pasif öğeler ve boş miktar, fason Nereye adet dolu, hal rozetleri ve istek iptali Geri al, yetkisizde öğe pasif', async ({ page, ac }) => {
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
  await ac('/uretim-emirleri?gorunum=akis&akis=kayitlar');
  const tablo = page.getByRole('table', { name: 'Üretim akışı' });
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

test('Üretim akışı: stok.istek yetkisi olmayanda yer listesi açılır, öğeler "Yetkiniz yok" ile pasif', async ({ page, ac }) => {
  await page.route('**/api/oturum', async (r) => {
    const c = await r.fetch();
    const g = (await c.json()) as { kullanici: { islemler: string[] } };
    g.kullanici.islemler = g.kullanici.islemler.filter((i) => i !== 'stok.istek');
    return r.fulfill({ response: c, json: g });
  });
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap([AKIS_SATIRI] as unknown as typeof SATIRLAR) }));
  await page.route('**/api/akis/uretim-akisi/yerler?*', (r) => r.fulfill({ json: yerCevabi(new URL(r.request().url()).searchParams.get('yon') ?? '') }));
  await ac('/uretim-emirleri?gorunum=akis&akis=kayitlar');
  const tablo = page.getByRole('table', { name: 'Üretim akışı' });
  await tablo.getByRole('button', { name: 'Nereye seç: OP 20' }).click();
  const oge = page.getByRole('menuitem', { name: /ORN İst B/ });
  await expect(oge).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByRole('menu').getByText('Yetkiniz yok').first()).toBeVisible();
  await foto(page, 'yetkisiz', page.getByRole('menu'));
});

// Test bakışı D6: fason yetkisizde fason öğesi kendi nedeniyle pasif; girdisi istasyonda olmayan satır "İstasyonda yok" der; taslak
// satırın Nereden/Nereye'si seçilmez, düz yazıdır.
test('Üretim akışı: fason yetkisizde fason öğesi pasif, girdisi olmayan satır "İstasyonda yok", taslak satırda yer seçilmez', async ({ page, ac }) => {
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
  await ac('/uretim-emirleri?gorunum=akis&akis=kayitlar');
  const tablo = page.getByRole('table', { name: 'Üretim akışı' });
  await expect(tablo.getByText('İstasyonda yok')).toBeVisible();

  await tablo.getByRole('button', { name: 'Nereye seç: OP 20' }).click();
  await expect(page.getByRole('menuitem', { name: /ORN Fason Kaplama/ })).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByRole('menu').getByText('Fasona gönderme yetkiniz yok')).toBeVisible();
  await expect(page.getByRole('menuitem', { name: /ORN İst B/ }), 'iç yer stok.istek ile seçilir').not.toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Üretim ekle' }).click();
  await expect(page.locator('.tc-tablo :is(select, input):focus')).toHaveCount(1);
  for (const deger of ['ORN-UE-7 · ORN Flanş · 50 adet', 'OP 30 ORN Taşlama']) await hucreYaz(page, deger, 'Tab');
  await expect(tablo.getByRole('button', { name: 'Yeni üretim Adım: OP 30 ORN Taşlama' }), 'taslağın adımı seçili').toBeVisible();
  await expect(tablo.getByRole('button', { name: 'Nereye seç: OP 30' })).toHaveCount(0);
  await expect(tablo.getByRole('button', { name: 'Nereden seç: OP 30' })).toHaveCount(0);
});

// 4248 G6: 4213 kural geçişi izi "Engel aşıldı" satırıdır: uyarı tonunda sonuç, Neden'de kural, kip, gerekçe ve engelin metni;
// geçtiği başlatmanın hemen altında.
test('Üretim akışı: aşılan engel "Engel aşıldı" sonucuyla, kural ve gerekçe Neden\'de, başlatmanın altında; sayfa taşmaz', async ({ page, ac }) => {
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
  await ac('/uretim-emirleri?gorunum=akis&akis=kayitlar');
  const tablo = page.getByRole('table', { name: 'Üretim akışı' });
  await expect(tablo.getByText('Engel aşıldı')).toHaveCount(2);
  await expect(tablo.getByText(/Gerekçe: ORN tezgah boş kaldı/)).toBeVisible();
  await expect(tablo.getByText(/Alışma kipi/)).toBeVisible();
  const ustte = await tablo.getByText('Başlatıldı').first().boundingBox();
  const altta = await tablo.getByText(/Sorarak geçti/).boundingBox();
  expect(ustte!.y, 'başlatma üstte, engel altında').toBeLessThan(altta!.y);
  await foto(page, 'g6-engel-sonuc', tablo.getByText('Engel aşıldı').first());
  await foto(page, 'g6-engel-asildi', tablo.getByText(/Sorarak geçti/));
  await sayfaTasmaz(page);
});

// 4275, 4471: elle üretim girişi engelleri Üretim kuralları tablosunun "Elle girişte" sütunundadır: engel başına Durdur / Uyarıyla geç
// (malzeme yok dahil, D2c), her zaman durduranlar notta. Yazma yapılmaz.
test('Üretim akışı 4275: Üretim kuralları tablosunda elle giriş hücreleri iki seçenek, malzeme yok dahil; sayfa taşmaz', async ({ page, ac }) => {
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
test('Üretim akışı 4278: aynı adlı makineler kodla seçilir', async ({ page, ac }) => {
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
  await ac('/uretim-emirleri?gorunum=akis&akis=kayitlar');
  const tablo = page.getByRole('table', { name: 'Üretim akışı' });
  await page.getByRole('button', { name: 'Üretim ekle' }).click();
  const kutu = page.locator('.tc-tablo select:focus');
  await expect(page.locator('.tc-tablo :is(select, input):focus')).toHaveCount(1);
  // 4394 Tab sırası: Emir, Adım, Sağlam, Hurda, Hurda nedeni, Üreten, Başlangıç, Bitiş, Makine.
  for (const [deger, tus] of [['ORN-UE-7 · ORN Flanş · 50 adet', 'Tab'], ['OP 30 ORN Taşlama', 'Tab'], ['40', 'Tab'], ['', 'Tab'], ['', 'Tab'], ['ORN Operatör', 'Tab'], ['', 'Tab'], ['', 'Tab']] as const) await hucreYaz(page, deger, tus);
  // Atanmış makine (4) koduyla görünür; liste iki makineyi kodlarıyla ayırır.
  expect((await kutu.locator('option').allInnerTexts()).map((x) => x.trim())).toEqual(['—', 'ORN-TAŞ-1 ORN Taşlama tezgahı', 'ORN-TAŞ-2 ORN Taşlama tezgahı']);
  await hucreYaz(page, 'ORN-TAŞ-2 ORN Taşlama tezgahı', 'Enter');
  await expect(tablo.getByRole('button', { name: 'Yeni üretim Makine: ORN-TAŞ-2 ORN Taşlama tezgahı' })).toBeVisible();
  await page.getByRole('button', { name: 'Kaydet (1)' }).click();
  await expect(page.getByText('1 üretim girişi yazıldı.')).toBeVisible();
  expect(govdeler.map((g) => g.makineId)).toEqual([6]);
  await sayfaTasmaz(page);
});

// 4394 D2 (Test bakışı): satır düzeni plan maddeleri 4, 6 ve 7.
// Hücre, tablonun kaydırılan kabının görünür alanında mı (kabın sol ve sağ kenarı arasında).
const kaptaGorunur = (hucre: Locator): Promise<boolean> => hucre.evaluate((td) => {
  let kap = td.parentElement;
  while (kap && !(kap.scrollWidth > kap.clientWidth && ['auto', 'scroll'].includes(getComputedStyle(kap).overflowX))) kap = kap.parentElement;
  const k = (kap ?? document.documentElement).getBoundingClientRect();
  const h = td.getBoundingClientRect();
  return h.left >= k.left - 1 && h.right <= Math.min(k.right, window.innerWidth) + 1;
});

test('Üretim akışı 4394 D2: 1280x800\'de Kalan, Sağlam, Hurda ve Sipariş adedi kaydırmadan; telefonda giriş kipinde süzgeç ve Yenile yok, Emir ilk ekranda', async ({ page, ac }) => {
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap(SATIRLAR) }));
  await page.route('**/api/adimli-emirler/elle-hareket/secenekler', (r) => r.fulfill({ json: SECENEKLER }));
  const genislik = page.viewportSize()!.width;
  if (genislik >= 1280) await page.setViewportSize({ width: 1280, height: 800 });
  await ac('/uretim-emirleri?gorunum=akis&akis=kayitlar');
  const tablo = page.getByRole('table', { name: 'Üretim akışı' });
  await expect(page.getByRole('combobox', { name: 'Zaman' })).toBeVisible();
  await page.getByRole('button', { name: 'Üretim ekle' }).click();
  await expect(page.locator('.tc-tablo :is(select, input):focus')).toHaveCount(1);
  await hucreYaz(page, 'ORN-UE-7 · ORN Flanş · 50 adet', 'Tab');
  await hucreYaz(page, 'OP 30 ORN Taşlama', 'Escape');
  if (genislik < 768) {
    // Giriş kipi: süzgeçler ve Yenile gizli; ilk taslak kartının Emir alanı ilk ekranda.
    await expect(page.getByRole('combobox', { name: 'Zaman' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Yenile/ })).toHaveCount(0);
    await page.evaluate(() => { window.scrollTo(0, 0); });
    const emir = await tablo.getByRole('button', { name: /^Yeni üretim Emir:/ }).boundingBox();
    expect(emir!.y + emir!.height, 'Emir alanı ilk ekranda').toBeLessThanOrEqual(page.viewportSize()!.height);
    return;
  }
  if (genislik < 1280) return;
  await tablo.evaluate((t) => { let k = t.parentElement; while (k) { k.scrollLeft = 0; k = k.parentElement; } });
  const adlar = (await tablo.getByRole('columnheader').allInnerTexts()).map((b) => b.trim());
  const satir = tablo.locator('tbody tr').first();
  for (const ad of ['Kalan', 'Sağlam', 'Hurda', 'Sipariş adedi']) {
    expect(await kaptaGorunur(satir.locator('td').nth(adlar.indexOf(ad))), `${ad} kaydırmadan görünür`).toBe(true);
  }
  await page.screenshot({ path: test.info().outputPath('uretim-akisi-1280x800.png') });
});

test('Üretim akışı 4394 D2: Emre göre "+" yalnız girilebilir emirde ve girilebilir adımda; bitmiş emirde ve operasyonunda yok', async ({ page, ac }) => {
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
  await ac('/uretim-emirleri?gorunum=akis&akis=kayitlar');
  if (page.viewportSize()!.width < 768) return;
  await page.getByRole('button', { name: 'Emre göre' }).click();
  const tablo = page.getByRole('table', { name: 'Üretim akışı' });
  await expect(tablo.getByRole('button', { name: 'ORN-UE-7 üretim ekle' })).toBeVisible();
  await expect(tablo.getByRole('button', { name: 'ORN-UE-7 OP 30 ORN Taşlama üretim ekle' })).toBeVisible();
  await expect(tablo.getByRole('button', { name: 'ORN-UE-7 OP 20 ORN Tornalama üretim ekle' })).toHaveCount(0);
  await expect(tablo.getByRole('button', { name: /^ORN-UE-9 .*üretim ekle$/ })).toHaveCount(0);
  await expect(tablo.getByText('ORN-UE-9', { exact: true }).first()).toBeVisible();
  await tablo.getByRole('button', { name: 'ORN-UE-7 üretim ekle' }).click();
  await expect(tablo.getByRole('button', { name: 'Yeni üretim Emir: ORN-UE-7 · ORN Flanş · 50 adet' })).toBeVisible();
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

test('Üretim akışı: fason ve dış kontrol adımı satırda işini gösterir, sayılmaz; fason tamamla aynı komutla', async ({ page, ac }) => {
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap(SATIRLAR) }));
  await page.route('**/api/adimli-emirler/elle-hareket/secenekler', (r) => r.fulfill({ json: SECENEKLER_D3 }));
  const komutlar: [string, unknown][] = [];
  await page.route('**/api/adimli-emirler/7/is-emirleri/32/*', async (r) => {
    komutlar.push([new URL(r.request().url()).pathname, r.request().postDataJSON()]);
    await new Promise((coz) => setTimeout(coz, 300));
    return r.fulfill({ json: { emir: null } });
  });
  await page.route('**/api/adimli-emirler/7/elle-hareket', (r) => { komutlar.push(['elle', null]); return r.fulfill({ json: { hareketId: 1, uyari: null } }); });
  await ac('/uretim-emirleri?gorunum=akis&akis=kayitlar');
  const tablo = page.getByRole('table', { name: 'Üretim akışı' });
  await page.getByRole('button', { name: 'Üretim ekle' }).click();
  await expect(page.locator('.tc-tablo input:focus')).toHaveCount(1);
  await hucreYaz(page, 'ORN-UE-7 · ORN Flanş · 40 adet', 'Tab');
  const kutu = page.locator('.tc-tablo select:focus');
  expect((await kutu.locator('option').allInnerTexts()).map((x) => x.trim())).toEqual(['—', 'OP 40 ORN Kaplama · fason', 'OP 50 ORN Giriş kontrol · dış kontrol']);
  await hucreYaz(page, 'OP 40 ORN Kaplama · fason', 'Enter');
  await expect(tablo.getByLabel('Fason: Önceki giden 10, dönen 10, firmada 0, gönderilebilir 30')).toBeVisible();
  // 4560: fason satırında Giden, Sağlam ve Hurda yazılır; kişi ve saat yazılmaz. Gidiş ve dönüş düğmeleri yok (satır yazar).
  await expect(tablo.getByRole('button', { name: /^Yeni üretim Giden:/ })).toHaveCount(1);
  await expect(tablo.getByRole('button', { name: /^Yeni üretim Üreten:/ })).toHaveCount(0);
  await expect(tablo.getByRole('button', { name: /Fasona gönder|Fason dönüşü/ })).toHaveCount(0);
  await expect(page.getByText('1 taslak · 1 eksik', { exact: true })).toBeVisible();
  // İpucu ve düğme hücrede sarar, kırpılmaz; ekranda görünür (Arayüz bakışı).
  const ipucuKirpilmaz = async (metin: string | RegExp) => {
    const i = tablo.locator('.tc-ua-ipucu').filter({ hasText: metin });
    expect(await i.evaluate((e) => {
      const kap = e.closest('td') ?? e.parentElement!;
      return Math.max(e.scrollWidth - e.clientWidth, e.getBoundingClientRect().right - kap.getBoundingClientRect().right);
    }), `${String(metin)} kırpılmaz`).toBeLessThanOrEqual(0);
  };
  await ipucuKirpilmaz('Önceki giden');
  await tablo.getByRole('button', { name: 'Fason tamamla' }).scrollIntoViewIfNeeded();
  await expect(tablo.getByRole('button', { name: 'Fason tamamla' })).toBeInViewport();
  await page.screenshot({ path: test.info().outputPath('uretim-akisi-fason.png') });
  const ilkOlcu = page.viewportSize()!;
  if (ilkOlcu.width === 360) {
    await page.setViewportSize({ width: 277, height: ilkOlcu.height });
    await ipucuKirpilmaz('Önceki giden');
    const d = tablo.getByRole('button', { name: 'Fason tamamla' });
    expect(await d.evaluate((e) => e.scrollWidth - e.clientWidth), 'Fason tamamla taşmaz').toBeLessThanOrEqual(0);
    await page.screenshot({ path: test.info().outputPath('uretim-akisi-fason-277.png') });
    await sayfaTasmaz(page);
    await page.setViewportSize(ilkOlcu);
  }
  await tablo.getByRole('button', { name: 'Fason tamamla' }).click();
  await expect.poll(() => komutlar).toEqual([['/api/adimli-emirler/7/is-emirleri/32/fason-tamamla', null]]);
  // Dış kontrol: karar Kalite Merkezi'nde, bağlantıyla.
  await tablo.getByRole('button', { name: /^Yeni üretim Adım:/ }).press('Enter');
  await hucreYaz(page, 'OP 50 ORN Giriş kontrol · dış kontrol', 'Enter');
  await expect(tablo.getByText("Dış kontrol: burada sayılmaz, karar Kalite Merkezi'nde girilir.")).toBeVisible();
  await expect(tablo.getByRole('link', { name: 'Kalite Merkezi' })).toHaveAttribute('href', '/kalite-merkezi/giris');
  await expect(tablo.getByRole('button', { name: /^Yeni üretim Giden:/ })).toHaveCount(0);
  await ipucuKirpilmaz('Dış kontrol: burada sayılmaz');
  await tablo.getByRole('link', { name: 'Kalite Merkezi' }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath('uretim-akisi-dis-kontrol.png') });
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

test('Üretim akışı: Fason tamamla dönen gönderilenden azken pasif, eşitken etkin; gönderilebilir 0 sayacı', async ({ page, ac }) => {
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap(SATIRLAR) }));
  await page.route('**/api/adimli-emirler/elle-hareket/secenekler', (r) => r.fulfill({ json: SECENEKLER_D3_SAYAC }));
  await ac('/uretim-emirleri?gorunum=akis&akis=kayitlar');
  const tablo = page.getByRole('table', { name: 'Üretim akışı' });
  await page.getByRole('button', { name: 'Üretim ekle' }).click();
  await hucreYaz(page, 'ORN-UE-7 · ORN Flanş · 40 adet', 'Tab');
  await hucreYaz(page, 'OP 41 ORN Kaplama A · fason', 'Enter');
  await expect(tablo.getByLabel('Fason: Önceki giden 40, dönen 30, firmada 10, gönderilebilir 0')).toBeVisible();
  await expect(tablo.getByRole('button', { name: 'Fason tamamla' })).toBeDisabled();
  await tablo.getByRole('button', { name: /^Yeni üretim Adım:/ }).press('Enter');
  await hucreYaz(page, 'OP 42 ORN Kaplama B · fason', 'Enter');
  await expect(tablo.getByLabel('Fason: Önceki giden 40, dönen 40, firmada 0, gönderilebilir 0')).toBeVisible();
  await expect(tablo.getByRole('button', { name: 'Fason tamamla' })).toBeEnabled();
  await expect(tablo.getByText('yetkiniz yok')).toHaveCount(0);
});

test('Üretim akışı: fason yetkisi olmayanda Giden yazılmaz ve Fason tamamla pasif, nedeni yazılı', async ({ page, ac }) => {
  await page.route('**/api/oturum', async (r) => {
    const c = await r.fetch();
    const g = (await c.json()) as { kullanici: { islemler: string[] } };
    g.kullanici.islemler = g.kullanici.islemler.filter((i) => i !== 'uretim-emirleri.fason');
    return r.fulfill({ response: c, json: g });
  });
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap(SATIRLAR) }));
  await page.route('**/api/adimli-emirler/elle-hareket/secenekler', (r) => r.fulfill({ json: SECENEKLER_D3 }));
  await ac('/uretim-emirleri?gorunum=akis&akis=kayitlar');
  const tablo = page.getByRole('table', { name: 'Üretim akışı' });
  await page.getByRole('button', { name: 'Üretim ekle' }).click();
  await hucreYaz(page, 'ORN-UE-7 · ORN Flanş · 40 adet', 'Tab');
  await hucreYaz(page, 'OP 40 ORN Kaplama · fason', 'Enter');
  await expect(tablo.getByRole('button', { name: /^Yeni üretim Giden:/ })).toHaveCount(0);
  await expect(tablo.getByRole('button', { name: /^Yeni üretim Sağlam:/ })).toHaveCount(1);
  await expect(tablo.getByRole('button', { name: 'Fason tamamla' })).toBeDisabled();
  await expect(tablo.getByText('Fasona gönderme ve fason tamamlama yetkiniz yok.')).toBeVisible();
});

// 4394 D4 (madde 11): fason dönüşü Üretim akışından, Mal kabul'deki komutla (POST /stok/mal-kabul, hizmet satırı ve fasonIsi).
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
test('Üretim akışı 4827: firmada görünenden çok dönen önceden sorulur; Adedi düzelt taslağı korur, onayda yalnız dönüş gider', async ({ page, ac }) => {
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
  await ac('/uretim-emirleri?gorunum=akis&akis=kayitlar');
  const tablo = page.getByRole('table', { name: 'Üretim akışı' });
  await page.getByRole('button', { name: 'Üretim ekle' }).click();
  await hucreYaz(page, 'ORN-UE-7 · ORN Flanş · 40 adet', 'Tab');
  await hucreYaz(page, 'OP 40 ORN Kaplama · fason', 'Tab');
  await hucreYaz(page, '5', 'Tab');
  await hucreYaz(page, '15', 'Enter');
  // Tek uygun satır (öbürü başka işin) kendiliğinden seçilir; seçim kutusu çıkmaz.
  await expect(page.getByRole('combobox', { name: /hizmet sipariş satırı/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Kaydet (1)' }).click();
  const p = page.getByRole('dialog', { name: 'Firmadakinden fazla girdiniz' });
  await expect(p.getByText('Gidiş yazıldı. Dönüş henüz kaydedilmedi.')).toBeVisible();
  await expect(p.getByText('Firmada 13 görünüyor, 15 girdiniz.')).toBeVisible();
  await expect(p.getByRole('button', { name: 'Adedi düzelt' })).toBeFocused();
  await sayfaTasmaz(page);
  await page.screenshot({ path: test.info().outputPath('uretim-akisi-fason-fazlasi.png') });
  await p.getByRole('button', { name: 'Adedi düzelt' }).click();
  await expect(p).toHaveCount(0);
  await expect(tablo.getByText(/Gidiş yazıldı, dönüş yazılmadı/)).toBeVisible();
  await page.getByRole('button', { name: 'Kaydet (1)' }).click();
  await p.getByRole('button', { name: '13 işle, 2 fazlayı bildir' }).click();
  await expect(page.getByText('ORN-UE-7 OP 40: 13 adet yazıldı, 2 fazla bildirildi.')).toBeVisible();
  const donus = (fasonIsi: object) => ({ tur: 'satin_alma', satirlar: [{ malzemeId: 77, miktar: '15', parti: null, siparisSatirId: 501, fasonIsi, ambalaj: null }] });
  expect(komutlar.map(([t, g]) => [t, g])).toEqual([['gidis', { adet: 5, engelOnayi: false }], ['donus', donus({ isEmriId: 32 })], ['donus', donus({ isEmriId: 32 })], ['donus', donus({ isEmriId: 32, fazlaBildirimi: 2 })]]);
  expect(new Set(komutlar.slice(1).map(([, , kimlik]) => kimlik)).size).toBe(1);
  expect(komutlar[0]![2]).not.toBe(komutlar[1]![2]);
});

test('Üretim akışı 4560: işin açık hizmet satırı yoksa dönüş siparişsiz yazılır ve bağ bekler (D3); çoksa satırda seçilir', async ({ page, ac }) => {
  let satirlar = [hizmetSatiri(502, 99)];
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap(SATIRLAR) }));
  await page.route('**/api/adimli-emirler/elle-hareket/secenekler', (r) => r.fulfill({ json: SECENEKLER_D4 }));
  await page.route('**/api/stok/acik-siparis-satirlari', (r) => r.fulfill({ json: { satirlar } }));
  await page.route('**/api/stok/fason-isleri?*', (r) => r.fulfill({ json: fasonIsiCevabi(2) }));
  const govdeler: unknown[] = [];
  await page.route('**/api/stok/mal-kabul', (r) => { govdeler.push(r.request().postDataJSON()); return r.fulfill({ json: { hareketIdler: [9] } }); });
  await ac('/uretim-emirleri?gorunum=akis&akis=kayitlar');
  const tablo = page.getByRole('table', { name: 'Üretim akışı' });
  await page.getByRole('button', { name: 'Üretim ekle' }).click();
  await hucreYaz(page, 'ORN-UE-7 · ORN Flanş · 40 adet', 'Tab');
  await hucreYaz(page, 'OP 40 ORN Kaplama · fason', 'Tab');
  await hucreYaz(page, '', 'Tab');
  await hucreYaz(page, '5', 'Enter');
  await page.getByRole('button', { name: 'Kaydet (1)' }).click();
  await expect(page.getByText('ORN-UE-7: dönüş yazıldı; hizmet sipariş bağı bekliyor (Mal kabul).')).toBeVisible();
  expect(govdeler).toHaveLength(1);
  expect((govdeler[0] as { satirlar: Record<string, unknown>[] }).satirlar[0]).not.toHaveProperty('siparisSatirId');
  expect((govdeler[0] as { satirlar: { fasonIsi: { isEmriId: number } }[] }).satirlar[0]!.fasonIsi.isEmriId).toBeGreaterThan(0);
  govdeler.length = 0;
  // İki uygun satır: seçim zorunlu, ileti seçim kutusunda.
  satirlar = [hizmetSatiri(501, 32), hizmetSatiri(503, 32)];
  await page.reload();
  await page.getByRole('button', { name: 'Üretim ekle' }).click();
  await hucreYaz(page, 'ORN-UE-7 · ORN Flanş · 40 adet', 'Tab');
  await hucreYaz(page, 'OP 40 ORN Kaplama · fason', 'Tab');
  await hucreYaz(page, '', 'Tab');
  await hucreYaz(page, '5', 'Enter');
  const secim = tablo.getByRole('combobox', { name: /Dönüşün hizmet sipariş satırı/ });
  await expect(secim).toBeVisible();
  await expect(tablo.getByText('Hizmet sipariş satırını seçin')).toBeVisible();
  await secim.selectOption({ label: 'ORN-SA-503 · ORN Kaplamacı · kalan 8 adet' });
  await expect(tablo.getByText('Hizmet sipariş satırını seçin')).toHaveCount(0);
  await page.getByRole('button', { name: 'Kaydet (1)' }).click();
  await expect.poll(() => govdeler.length).toBe(1);
  expect((govdeler[0] as { satirlar: { siparisSatirId: number }[] }).satirlar[0]!.siparisSatirId).toBe(503);
});

test('Üretim akışı: Mal kabul ve fason dönüşü yetkisi olmayanda Sağlam/Hurda yazılmaz, nedeni yazılı; fason yetkisi de yoksa iki neden alt alta', async ({ page, ac }) => {
  let suzulen = ['stok.giris', 'stok.fason-donus'];
  await page.route('**/api/oturum', async (r) => {
    const c = await r.fetch();
    const g = (await c.json()) as { kullanici: { islemler: string[] } };
    g.kullanici.islemler = g.kullanici.islemler.filter((i) => !suzulen.includes(i));
    return r.fulfill({ response: c, json: g });
  });
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap(SATIRLAR) }));
  await page.route('**/api/adimli-emirler/elle-hareket/secenekler', (r) => r.fulfill({ json: SECENEKLER_D4 }));
  await ac('/uretim-emirleri?gorunum=akis&akis=kayitlar');
  const tablo = page.getByRole('table', { name: 'Üretim akışı' });
  await page.getByRole('button', { name: 'Üretim ekle' }).click();
  await hucreYaz(page, 'ORN-UE-7 · ORN Flanş · 40 adet', 'Tab');
  await hucreYaz(page, 'OP 40 ORN Kaplama · fason', 'Enter');
  await expect(tablo.getByRole('button', { name: /^Yeni üretim Sağlam:/ })).toHaveCount(0);
  await expect(tablo.getByRole('button', { name: /^Yeni üretim Giden:/ })).toHaveCount(1);
  await expect(tablo.getByText('Fason dönüşü yazma yetkiniz yok', { exact: false })).toBeVisible();
  suzulen = [...suzulen, 'uretim-emirleri.fason'];
  await page.reload();
  await page.getByRole('button', { name: 'Üretim ekle' }).click();
  await hucreYaz(page, 'ORN-UE-7 · ORN Flanş · 40 adet', 'Tab');
  await hucreYaz(page, 'OP 40 ORN Kaplama · fason', 'Enter');
  await expect(tablo.getByRole('button', { name: /^Yeni üretim (Giden|Sağlam|Hurda):/ })).toHaveCount(0);
  await expect(tablo.getByRole('button', { name: 'Fason tamamla' })).toBeDisabled();
  await expect(tablo.getByText('Fasona gönderme ve fason tamamlama yetkiniz yok.')).toBeVisible();
  await tablo.getByText('Fason dönüşü yazma yetkiniz yok', { exact: false }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath('uretim-akisi-fason-yetkisiz.png') });
  const olcu = page.viewportSize()!;
  if (olcu.width === 360) {
    await page.setViewportSize({ width: 277, height: olcu.height });
    await tablo.getByText('Fason dönüşü yazma yetkiniz yok', { exact: false }).scrollIntoViewIfNeeded();
    await sayfaTasmaz(page);
    await page.setViewportSize(olcu);
  }
});

// 4401 D3: Başka yere taşı. Son taşımanın yanında menü; bugünkü yer listede yok. Seçilen yer satırda onaylanır (rota dışında gerekçe),
// tek istek son taşımayı geri alıp parçayı yeni yere gönderir; çift tık tek istek, istek kimliği gövdedeki kaynak kimliğiyle aynı.
test('Üretim akışı 4401 D3: Başka yere taşı menüsü bugünkü yeri listelemez; rota dışı gerekçe ister; çift tık tek istek', async ({ page, ac }) => {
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
  await ac('/uretim-emirleri?gorunum=akis&akis=kayitlar');
  const tablo = page.getByRole('table', { name: 'Üretim akışı' });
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
test('Üretim akışı 4500: stok satırında Düzelt menüsü ve pencere taşmaz; onay düğmesi görünür', async ({ page, ac }) => {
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
  await ac('/uretim-emirleri?gorunum=akis&akis=kayitlar');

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

// 4560 (karar tur 1, kullanıcı yazısı 17.12): fason satırında gidiş ve dönüş tek satırda, tek Kaydet; bugünkü iki komut (fasona gönder,
// Mal kabul fason dönüşü). Dönüş reddedilirse gidiş yazılmış kalır, satır bunu söyler; ikinci Kaydet gidişi yeniden göndermez.
test('Üretim akışı 4560: fason satırında Giden, Sağlam, Hurda tek Kaydet; dönüş reddinde gidiş tekrar gitmez', async ({ page, ac }) => {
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
  await ac('/uretim-emirleri?gorunum=akis&akis=kayitlar');
  const tablo = page.getByRole('table', { name: 'Üretim akışı' });
  await page.getByRole('button', { name: 'Üretim ekle' }).click();
  await hucreYaz(page, 'ORN-UE-7 · ORN Flanş · 40 adet', 'Tab');
  await hucreYaz(page, 'OP 40 ORN Kaplama · fason', 'Tab');
  await expect(tablo.getByLabel('Fason: Önceki giden 10, dönen 2, firmada 8, gönderilebilir 30')).toBeVisible();
  await hucreYaz(page, '20', 'Tab');
  await hucreYaz(page, '25', 'Tab');
  await hucreYaz(page, '', 'Escape');
  await page.getByRole('button', { name: 'Kaydet (1)' }).click();
  await expect(tablo.getByText('Gidiş yazıldı, dönüş yazılmadı: ORN dönüş reddedildi')).toBeVisible();
  ret = false;
  await page.getByRole('button', { name: 'Kaydet (1)' }).click();
  await expect(page.getByText('0 taslak', { exact: true }).or(page.getByRole('button', { name: 'Üretim ekle' }))).toBeVisible();
  const donus = { tur: 'satin_alma', satirlar: [{ malzemeId: 77, miktar: '25', parti: null, siparisSatirId: 71, fasonIsi: { isEmriId: 32 }, ambalaj: null }] };
  expect(komutlar.map(([t, g]) => [t, g])).toEqual([['gidis', { adet: 20, engelOnayi: false }], ['donus', donus], ['donus', donus]]);
  // Dönüşün tekrarı aynı istek kimliğiyle (tekrar korumalı); gidişin kimliği ayrı.
  expect(komutlar[1]![2]).toBe(komutlar[2]![2]);
  expect(komutlar[0]![2]).not.toBe(komutlar[1]![2]);
  await sayfaTasmaz(page);
});

test('Üretim akışı 4820: fason dönüşü siparişi aşınca aynı pencere sorar; onaydan sonra yalnız dönüş gider', async ({ page, ac }) => {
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
  await ac('/uretim-emirleri?gorunum=akis&akis=kayitlar');
  const tablo = page.getByRole('table', { name: 'Üretim akışı' });
  await page.getByRole('button', { name: 'Üretim ekle' }).click();
  await hucreYaz(page, 'ORN-UE-7 · ORN Flanş · 40 adet', 'Tab');
  await hucreYaz(page, 'OP 40 ORN Kaplama · fason', 'Tab');
  await hucreYaz(page, '20', 'Tab');
  await hucreYaz(page, '25', 'Tab');
  await hucreYaz(page, '', 'Escape');
  await page.getByRole('button', { name: 'Kaydet (1)' }).click();
  const soru = page.getByRole('dialog', { name: 'Siparişten fazla mal kabul' });
  await expect(soru.getByText('17 adet')).toBeVisible();
  await expect(soru.getByText('Gidiş yazıldı. Bu mal kabul henüz kaydedilmedi.', { exact: false })).toBeVisible();
  await soru.getByRole('button', { name: 'Düzelt' }).click();
  await expect(soru).toHaveCount(0);
  await expect(tablo.getByText('Gidiş yazıldı, dönüş yazılmadı: Mal kabul onay bekliyor.')).toBeVisible();
  await page.getByRole('button', { name: 'Kaydet (1)' }).click();
  await soru.getByRole('button', { name: 'Yine de kaydet' }).click();
  await expect(page.getByText('1 fason satırı yazıldı.')).toBeVisible();
  await expect(soru).toHaveCount(0);
  expect(gidis).toBe(1);
  expect(donusler.map((g) => g.asimOnayi)).toEqual([undefined, undefined, [{ siparisSatirId: 71, fazla: '17.0000', tekrar: false }]]);
  await sayfaTasmaz(page);
});

test('Üretim akışı 4820: onaylı dönüşün cevabı yitirilirse yeniden kaydetmek aynı kimlikle aynı onayı gönderir, bir daha sormaz', async ({ page, ac }) => {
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
  await ac('/uretim-emirleri?gorunum=akis&akis=kayitlar');
  await page.getByRole('button', { name: 'Üretim ekle' }).click();
  await hucreYaz(page, 'ORN-UE-7 · ORN Flanş · 40 adet', 'Tab');
  await hucreYaz(page, 'OP 40 ORN Kaplama · fason', 'Tab');
  await hucreYaz(page, '20', 'Tab');
  await hucreYaz(page, '25', 'Tab');
  await hucreYaz(page, '', 'Escape');
  await page.getByRole('button', { name: 'Kaydet (1)' }).click();
  const soru = page.getByRole('dialog', { name: 'Siparişten fazla mal kabul' });
  await soru.getByRole('button', { name: 'Yine de kaydet' }).click();
  await expect(soru).toHaveCount(0);
  const kaydet = page.getByRole('button', { name: 'Kaydet (1)' });
  await expect(kaydet).toBeEnabled();
  const kopan = donusler.length;
  expect(kopan).toBeGreaterThan(1);
  kopuk = false;
  await kaydet.click();
  await expect(page.getByText('1 fason satırı yazıldı.')).toBeVisible();
  expect(donusler).toHaveLength(kopan + 1);
  expect(donusler[1]!.govde.asimOnayi).toEqual([{ siparisSatirId: 71, fazla: '17.0000', tekrar: false }]);
  for (const d of donusler.slice(2)) expect(d).toEqual(donusler[1]);
});

test('Üretim akışı 4827 ve 4820: iki soru art arda gelince ikinci onay ilkini düşürmez', async ({ page, ac }) => {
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
  await ac('/uretim-emirleri?gorunum=akis&akis=kayitlar');
  await page.getByRole('button', { name: 'Üretim ekle' }).click();
  await hucreYaz(page, 'ORN-UE-7 · ORN Flanş · 40 adet', 'Tab');
  await hucreYaz(page, 'OP 40 ORN Kaplama · fason', 'Tab');
  await hucreYaz(page, '', 'Tab');
  await hucreYaz(page, '12', 'Enter');
  await page.getByRole('button', { name: 'Kaydet (1)' }).click();
  await page.getByRole('dialog', { name: 'Firmadakinden fazla girdiniz' }).getByRole('button', { name: '10 işle, 2 fazlayı bildir' }).click();
  await page.getByRole('dialog', { name: 'Siparişten fazla mal kabul' }).getByRole('button', { name: 'Yine de kaydet' }).click();
  await expect(page.getByText('ORN-UE-7 OP 40: 10 adet yazıldı, 2 fazla bildirildi.')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(onaylar).toEqual([[undefined, undefined], [2, undefined], [2, '2.0000']]);
});

// 4560 D2 (karar 17.12 madde 3): gönderilebilir adedi aşan Giden hücrede hata değildir; sunucu Uyarıyla geç'te 409 elleEngelleri döner, satır
// engeli ve "Onaylayıp yaz"ı gösterir; onay aynı gidişi engelOnayi ile yeni istek kimliğiyle gönderir.
test('Üretim akışı 4560 D2: gönderilebilir aşımında satır onay ister, Onaylayıp yaz engelOnayi ile yeni kimlikle gönderir', async ({ page, ac }) => {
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
  await ac('/uretim-emirleri?gorunum=akis&akis=kayitlar');
  const tablo = page.getByRole('table', { name: 'Üretim akışı' });
  await page.getByRole('button', { name: 'Üretim ekle' }).click();
  await hucreYaz(page, 'ORN-UE-7 · ORN Flanş · 40 adet', 'Tab');
  await hucreYaz(page, 'OP 40 ORN Kaplama · fason', 'Tab');
  await hucreYaz(page, '31', 'Enter');
  await expect(tablo.getByText(/En çok \d+ gönderilebilir/)).toHaveCount(0);
  await page.getByRole('button', { name: 'Kaydet (1)' }).click();
  const engel = tablo.getByRole('list', { name: 'Uyarıyla geçilecek engeller' });
  await expect(engel).toContainText('Önceki adımda sayılmamış parça fasona gidiyor');
  await expect(engel).toContainText(metin);
  await sayfaTasmaz(page);
  await tablo.getByRole('button', { name: 'Onaylayıp yaz' }).click();
  await expect(page.getByText('0 taslak', { exact: true }).or(page.getByRole('button', { name: 'Üretim ekle' }))).toBeVisible();
  expect(gidisler.map(([g]) => g)).toEqual([{ adet: 31, engelOnayi: false }, { adet: 31, engelOnayi: true }]);
  expect(gidisler[0]![1]).not.toBe(gidisler[1]![1]);
});

// Test 4560 D1 tur 1: Hurda dönüş gövdesinde hasarAdet; gidişte taşınamayan uyarısı; iki uygun hizmet satırında seçimsiz Kaydet hiç istek göndermez.
test('Üretim akışı 4560: Hurda hasarAdet olarak gider, taşınamayan uyarısı; seçimsiz hizmet satırında Kaydet istek göndermez', async ({ page, ac }) => {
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
  await ac('/uretim-emirleri?gorunum=akis&akis=kayitlar');
  const tablo = page.getByRole('table', { name: 'Üretim akışı' });
  const doldur = async (giden: string, saglam: string, hurda: string) => {
    await page.getByRole('button', { name: 'Üretim ekle' }).click();
    await hucreYaz(page, 'ORN-UE-7 · ORN Flanş · 40 adet', 'Tab');
    await hucreYaz(page, 'OP 40 ORN Kaplama · fason', 'Tab');
    await hucreYaz(page, giden, 'Tab');
    await hucreYaz(page, saglam, 'Tab');
    await hucreYaz(page, hurda, 'Enter');
  };
  await doldur('6', '3', '2');
  await expect(page.getByText('1 taslak · 1 eksik', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Kaydet (1)' }).click();
  await expect(page.getByText('1 hücre eksik', { exact: false })).toBeVisible();
  await expect(tablo.getByText('Hizmet sipariş satırını seçin')).toBeVisible();
  expect(istekler).toEqual([]);
  satirlar = [hizmetSatiri(501, 32)];
  await page.reload();
  await doldur('6', '3', '2');
  await page.getByRole('button', { name: 'Kaydet (1)' }).click();
  await expect(page.getByText('ORN-UE-7 fasona gönderildi; 5 adet stoktan taşınamadı', { exact: false })).toBeVisible();
  await expect.poll(() => istekler.length).toBe(2);
  expect(istekler).toEqual([
    ['gidis', { adet: 6, engelOnayi: false }],
    ['donus', { tur: 'satin_alma', satirlar: [{ malzemeId: 77, miktar: '3', parti: null, siparisSatirId: 501, fasonIsi: { isEmriId: 32, hasarAdet: 2 }, ambalaj: null }] }],
  ]);
});

// 4668 D1 (kabul 1, 3, 4, 5): firması seçilmemiş fason adımında Firma satırda seçilir. Kayıtsız sipariş tedarikçisi adıyla yazılır, seçim
// boş kalır; işaretsiz tedarikçi aramada gelir ve onay kutusu olmadan Kaydet istek göndermez. Firma ve gidiş tek komutta gider.
const firmasizAdim = (siparis: { no: string; firmaId: number | null; tedarikciAdi: string | null } | null, id: number | null = null) => ({
  ...SECENEKLER_D3, emirler: [{ ...SECENEKLER_D3.emirler[0]!, adimlar: [
    { ...fasonAdimi(32, 40, 'ORN Kaplama', { gonderilebilir: 40, gonderilen: 0, donen: 0 }), fasonFirma: { id, ad: id === null ? null : 'ORN Fason Kaplama', siparis } },
  ] }],
});
const FASON_LISTESI = { firmalar: [{ id: 8, kod: 'ORN-F8', ad: 'ORN Fason Kaplama', fason: true }] };

test('Üretim akışı 4668: kayıtsız tedarikçi adıyla; işaretsiz tedarikçi aramada, onaysız Kaydet gitmez; firma gidişle tek komut', async ({ page, ac }) => {
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap(SATIRLAR) }));
  await page.route('**/api/adimli-emirler/elle-hareket/secenekler', (r) => r.fulfill({ json: firmasizAdim({ no: 'SP-ORN-1', firmaId: null, tedarikciAdi: 'ORN Kayıtsız' }) }));
  await page.route('**/api/stok/acik-siparis-satirlari', (r) => r.fulfill({ json: { satirlar: [] } }));
  await page.route('**/api/adimli-emirler/fason-firmalari*', (r) => r.fulfill({
    json: new URL(r.request().url()).searchParams.has('ara') ? { firmalar: [...FASON_LISTESI.firmalar, { id: 61, kod: null, ad: 'ORN Tedarik', fason: false }] } : FASON_LISTESI,
  }));
  const gidisler: unknown[] = [];
  await page.route('**/api/adimli-emirler/7/is-emirleri/32/fason-gidis', (r) => { gidisler.push(r.request().postDataJSON()); return r.fulfill({ json: { emir: null, hareketId: 1, tasinamayan: 0 } }); });
  await ac('/uretim-emirleri?gorunum=akis&akis=kayitlar');
  const tablo = page.getByRole('table', { name: 'Üretim akışı' });
  await page.getByRole('button', { name: 'Üretim ekle' }).click();
  await hucreYaz(page, 'ORN-UE-7 · ORN Flanş · 40 adet', 'Tab');
  await hucreYaz(page, 'OP 40 ORN Kaplama · fason', 'Tab');
  // 4668: giden kutusu adıyla yazılır (firmasız fason satırında Adım hücresinde Firma alanı da var).
  await tablo.getByRole('textbox', { name: 'Yeni üretim Giden' }).fill('5');
  await expect(tablo.getByText("SP-ORN-1 tedarikçisi 'ORN Kayıtsız' kayıtlı firma değil.")).toBeVisible();
  await expect(tablo.getByRole('button', { name: 'Firma' })).toContainText('Firma seçin');
  await expect(tablo.getByText('Firma seçin', { exact: true }).last()).toBeVisible();
  await page.getByRole('button', { name: /^Kaydet/ }).click();
  expect(gidisler).toEqual([]);
  await tablo.getByRole('button', { name: 'Firma' }).click();
  await page.getByRole('combobox', { name: 'Firma ara' }).fill('ORN Ted');
  await page.getByRole('option', { name: /ORN Tedarik/ }).click();
  await expect(tablo.getByText('Fason olarak işaretleme onayı gerekir')).toBeVisible();
  await page.getByRole('button', { name: /^Kaydet/ }).click();
  expect(gidisler).toEqual([]);
  await sayfaTasmaz(page);
  await tablo.getByLabel('Fason olarak işaretle ve kullan').check();
  await page.getByRole('button', { name: 'Kaydet (1)' }).click();
  await expect(page.getByText('0 taslak', { exact: true }).or(page.getByRole('button', { name: 'Üretim ekle' }))).toBeVisible();
  expect(gidisler).toEqual([{ adet: 5, engelOnayi: false, firmaId: 61, fasonIsaretle: true }]);
});

test('Üretim akışı 4668: siparişin kayıtlı tedarikçisi öneri olarak seçili, farklı seçimde uyarı; dolu firma salt okunur', async ({ page, ac }) => {
  let secenek: unknown = firmasizAdim({ no: 'SP-ORN-2', firmaId: 8, tedarikciAdi: null });
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap(SATIRLAR) }));
  await page.route('**/api/adimli-emirler/elle-hareket/secenekler', (r) => r.fulfill({ json: secenek }));
  await page.route('**/api/stok/acik-siparis-satirlari', (r) => r.fulfill({ json: { satirlar: [] } }));
  await page.route('**/api/adimli-emirler/fason-firmalari*', (r) => r.fulfill({ json: { firmalar: [...FASON_LISTESI.firmalar, { id: 9, kod: 'ORN-F9', ad: 'ORN Fason Boya', fason: true }] } }));
  const gidisler: unknown[] = [];
  await page.route('**/api/adimli-emirler/7/is-emirleri/32/fason-gidis', (r) => { gidisler.push(r.request().postDataJSON()); return r.fulfill({ json: { emir: null, hareketId: 1, tasinamayan: 0 } }); });
  await ac('/uretim-emirleri?gorunum=akis&akis=kayitlar');
  const tablo = page.getByRole('table', { name: 'Üretim akışı' });
  await page.getByRole('button', { name: 'Üretim ekle' }).click();
  await hucreYaz(page, 'ORN-UE-7 · ORN Flanş · 40 adet', 'Tab');
  await hucreYaz(page, 'OP 40 ORN Kaplama · fason', 'Tab');
  // 4668: giden kutusu adıyla yazılır (firmasız fason satırında Adım hücresinde Firma alanı da var).
  await tablo.getByRole('textbox', { name: 'Yeni üretim Giden' }).fill('3');
  await page.keyboard.press('Enter');
  await expect(tablo.getByRole('button', { name: 'Firma' })).toContainText('ORN Fason Kaplama');
  await tablo.getByRole('button', { name: 'Firma' }).click();
  await page.getByRole('option', { name: /ORN Fason Boya/ }).click();
  await expect(tablo.getByText('Seçilen firma SP-ORN-2 tedarikçisinden farklı.')).toBeVisible();
  await page.getByRole('button', { name: 'Kaydet (1)' }).click();
  await expect(page.getByText('0 taslak', { exact: true }).or(page.getByRole('button', { name: 'Üretim ekle' }))).toBeVisible();
  expect(gidisler).toEqual([{ adet: 3, engelOnayi: false, firmaId: 9 }]);

  secenek = firmasizAdim(null, 8);
  await page.reload();
  await page.getByRole('button', { name: 'Üretim ekle' }).click();
  await hucreYaz(page, 'ORN-UE-7 · ORN Flanş · 40 adet', 'Tab');
  await hucreYaz(page, 'OP 40 ORN Kaplama · fason', 'Tab');
  // 4668: giden kutusu adıyla yazılır (firmasız fason satırında Adım hücresinde Firma alanı da var).
  await tablo.getByRole('textbox', { name: 'Yeni üretim Giden' }).fill('2');
  await page.keyboard.press('Enter');
  await expect(tablo.getByText('Firma: ORN Fason Kaplama')).toBeVisible();
  await expect(tablo.getByRole('button', { name: 'Firma' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Kaydet (1)' }).click();
  await expect(page.getByText('0 taslak', { exact: true }).or(page.getByRole('button', { name: 'Üretim ekle' }))).toBeVisible();
  expect(gidisler.at(-1)).toEqual({ adet: 2, engelOnayi: false });
});
