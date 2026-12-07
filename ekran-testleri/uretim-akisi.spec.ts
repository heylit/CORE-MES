import type { Page } from '@playwright/test';
import { expect, test } from './ortak.ts';

// 4218 dilim 1 + 4219 D4: Üretim emirleri > Üretim akışı. Uç sahte cevapla denenir (sıralama ve süzme sunucu testinde);
// ekran kuralları: reddedilen satır "Reddedildi · sahip <sistem>" etiketini taşır, "Yalnız sorunlu" sunucuya sorunlu=1 gönderir,
// sorunlu aşama çipi sorunlu sayısını gösterir, satır seçilince yan pencere açılır, sayfa taşmaz.
test.use({ hesap: 'ornek.yonetici' });

const sayfaTasmaz = async (page: Page): Promise<void> => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'sayfa yatay taşmaz').toBeLessThanOrEqual(0);
};
const BOS = { emir: null, parca: null, adim: null, makine: null, istasyon: null, ureten: null, baslangic: null, bitis: null, sureDk: null, saglam: null, hurda: null, kaynak: null, sahip: null, neden: null };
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
  satirlar, sayfa: 1, sayfaBoyu: 50, toplam: satirlar.length, kesildi: false,
  asamalar: { emir: say(0, 0), hazirlik: say(0, 0), gonderim: say(0, 0), malzeme: say(0, 0), uretim: say(2, 1), kalite: say(0, 0), fason: say(0, 0), stok: say(0, 0), kapanis: say(1, 1) },
});

test('Üretim akışı: ret etiketi sahibi gösterir, yalnız sorunlu sunucuya gider, satır yan pencerede açılır; sayfa taşmaz', async ({ page, ac }) => {
  const istekler: URLSearchParams[] = [];
  await page.route('**/api/akis/uretim-akisi?*', (r) => {
    const q = new URL(r.request().url()).searchParams;
    istekler.push(q);
    return r.fulfill({ json: cevap(q.get('sorunlu') === '1' ? SATIRLAR.filter((s) => s.sonuc === 'reddedildi') : SATIRLAR) });
  });
  await ac('/uretim-emirleri?gorunum=akis');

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
test('Üretim akışı: Saat sırası / Emre göre, grup toplamları, seçim kalır', async ({ page, ac }) => {
  const satirlar = [
    ...SATIRLAR,
    { ...BOS, id: 'k4', zaman: '2026-12-05T06:30:00Z', asama: 'uretim', islem: 'Çalışma', sonuc: 'yazildi', emir: { id: 7, no: 'ORN-UE-7' },
      parca: { no: 'ORN-PRC-1', ad: 'ORN Flanş' }, adim: { id: 2, opNo: 10, ad: 'ORN Kesim' }, saglam: 15, hurda: 2 },
    { ...BOS, id: 'r5', zaman: '2026-12-05T06:20:00Z', asama: 'uretim', islem: 'Sağlam sayım', sonuc: 'reddedildi', emir: { id: 7, no: 'ORN-UE-7' },
      adim: { id: 3, opNo: 20, ad: 'ORN Tornalama' }, saglam: 9, hurda: 4 },
  ];
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap(satirlar as typeof SATIRLAR) }));
  await ac('/uretim-emirleri?gorunum=akis');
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
  if (deger !== '') {
    if (await kutu.count() > 0) await kutu.selectOption({ label: deger });
    else await page.keyboard.type(deger);
  }
  await page.keyboard.press(tus);
};
const SECENEKLER = {
  emirler: [{ id: 7, no: 'ORN-UE-7', parca: 'ORN Flanş', adimlar: [{ id: 31, opNo: 30, ad: 'ORN Taşlama', makineId: 4, makineler: [{ id: 4, ad: 'ORN-TAŞ-1' }, { id: 6, ad: 'ORN-TAŞ-2' }], operatorIdleri: [2] }] }],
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
  await ac('/uretim-emirleri?gorunum=akis');
  const tablo = page.getByRole('table', { name: 'Üretim akışı' });
  const telefon = page.viewportSize()!.width < 768;

  const doldur = async () => {
    await page.getByRole('button', { name: 'Üretim ekle' }).click();
    // Yeni satırın ilk hücresi açılıp odak alınca yazılır.
    await expect(page.locator('.tc-tablo select:focus')).toHaveCount(1);
    for (const [deger, tus] of [['ORN-UE-7 ORN Flanş', 'Tab'], ['OP 30 ORN Taşlama', 'Tab'], ['', 'Tab'], ['ORN Operatör', 'Tab'], ['05.12 08:00', 'Tab'], ['05.12 10:30', 'Tab'], ['40', 'Tab'], ['2', 'Tab'], ['ORN Çapak', 'Enter']] as const) {
      await hucreYaz(page, deger, tus);
    }
  };
  await doldur();
  await expect(tablo.getByText('Taslak', { exact: true })).toBeVisible();
  await expect(page.getByText('1 taslak', { exact: true })).toBeVisible();
  // Adım seçilince atanmış makinesi görünür; dokunulmazsa gövdede boş gider (sunucu atanmış makineyle başlatır).
  await expect(tablo.getByRole('button', { name: 'Yeni üretim Makine: ORN-TAŞ-1' })).toBeVisible();
  // Giriş kipi: telefonda yalnız taslak kartı; geniş ekranda kayıtlar taslağın altında kalır.
  await expect(tablo.getByText('ORN bu emir SmartES üretimidir')).toHaveCount(telefon ? 0 : 1);
  // Kaydetmeden önce uyarı: giriş adımı bitirir, sonradan değiştirilemez.
  await expect(page.getByRole('note').filter({ hasText: 'Kaydedilen giriş adımı bitirir' })).toBeVisible();
  const kaydet = await page.getByRole('button', { name: 'Kaydet (1)' }).boundingBox();
  if (telefon) {
    // Telefonda Kaydet ile tablo seçenekleri aynı satırda; seçenekler tek başına alt satıra düşmez.
    const secenek = await page.getByLabel('Tablo seçenekleri', { exact: true }).locator('xpath=self::summary').boundingBox();
    expect(Math.abs(kaydet!.y + kaydet!.height / 2 - (secenek!.y + secenek!.height / 2))).toBeLessThan(4);
  } else {
    // Geniş ekranda giriş sütunları Sonuç'tan hemen sonra; aşama çipleri taslak denetimlerinin üstünde tam satır.
    const basliklar = (await tablo.getByRole('columnheader').allInnerTexts()).map((b) => b.trim());
    expect(basliklar.slice(0, 4)).toEqual(['Zaman', 'Sonuç', 'Emir', 'Adım']);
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
  await ac('/uretim-emirleri?gorunum=akis');
  const tablo = page.getByRole('table', { name: 'Üretim akışı' });
  await page.getByRole('button', { name: 'Üretim ekle' }).click();
  await expect(page.locator('.tc-tablo select:focus')).toHaveCount(1);
  for (const [deger, tus] of [['ORN-UE-7 ORN Flanş', 'Tab'], ['OP 30 ORN Taşlama', 'Tab'], ['', 'Tab'], ['ORN Operatör', 'Tab'], ['05.12 08:00', 'Tab'], ['05.12 10:30', 'Tab'], ['40', 'Enter']] as const) {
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

// 4270: taslak satırının seçim hücreleri açılır liste gibi görünür (kutu ve ok) ve açılınca listenin tamamı gelir. Üreten adımın
// istasyonunda çalışabilen operatörlerdir; tek adımlı emirde adım, tek adaylı adımda Üreten kendiliğinden seçilir.
const SECENEKLER_4270 = {
  emirler: [
    { id: 7, no: 'ORN-UE-7', parca: 'ORN Flanş', adimlar: [{ id: 31, opNo: 30, ad: 'ORN Taşlama', makineId: null, makineler: [{ id: 4, ad: 'ORN-TAŞ-1' }, { id: 6, ad: 'ORN-TAŞ-2' }], operatorIdleri: [2] }] },
    { id: 8, no: 'ORN-UE-8', parca: 'ORN Mil', adimlar: [
      { id: 41, opNo: 10, ad: 'ORN Tornalama', makineId: null, makineler: [{ id: 9, ad: 'ORN-TRN-1' }], operatorIdleri: [2, 3] },
      { id: 42, opNo: 20, ad: 'ORN Frezeleme', makineId: null, makineler: [{ id: 10, ad: 'ORN-FRZ-1' }], operatorIdleri: [3] },
    ] },
  ],
  operatorler: [{ id: 2, ad: 'ORN Operatör' }, { id: 3, ad: 'ORN Operatör İki' }, { id: 5, ad: 'ORN Başka Merkez' }],
  hurdaNedenleri: [{ id: 5, ad: 'ORN Çapak' }],
};

test('Üretim akışı: seçim hücreleri açılır liste; Üreten adıma uygun, tek aday kendiliğinden seçilir', async ({ page, ac }) => {
  await page.route('**/api/akis/uretim-akisi?*', (r) => r.fulfill({ json: cevap(SATIRLAR) }));
  await page.route('**/api/adimli-emirler/elle-hareket/secenekler', (r) => r.fulfill({ json: SECENEKLER_4270 }));
  await ac('/uretim-emirleri?gorunum=akis');
  const tablo = page.getByRole('table', { name: 'Üretim akışı' });
  await page.getByRole('button', { name: 'Üretim ekle' }).click();
  const kutu = page.locator('.tc-tablo select:focus');
  await expect(kutu).toHaveCount(1);
  const basliklar = async () => (await kutu.locator('option').allInnerTexts()).map((x) => x.trim());
  expect(await basliklar()).toEqual(['—', 'ORN-UE-7 ORN Flanş', 'ORN-UE-8 ORN Mil']);
  await hucreYaz(page, 'ORN-UE-8 ORN Mil', 'Escape');
  await expect(kutu).toHaveCount(0);
  // Adım seçilmeden Üreten bütün operatörlerdir.
  await tablo.getByRole('button', { name: /^Yeni üretim Üreten:/ }).press('Enter');
  expect(await basliklar()).toEqual(['—', 'ORN Operatör', 'ORN Operatör İki', 'ORN Başka Merkez']);
  await page.keyboard.press('Escape');
  // Beş seçim sütununun hepsi açılır liste.
  for (const ad of ['Emir', 'Adım', 'Makine', 'Üreten', 'Hurda nedeni']) {
    await expect(tablo.getByRole('button', { name: new RegExp(`^Yeni üretim ${ad}:`) })).toHaveAttribute('aria-haspopup', 'listbox');
  }
  await tablo.getByRole('button', { name: /^Yeni üretim Emir:/ }).press('Enter');
  await hucreYaz(page, 'ORN-UE-8 ORN Mil', 'Tab');
  // İki adımlı emirde adım seçilmez; liste yalnız bu emrin adımları.
  await expect(kutu).toHaveCount(1);
  expect(await basliklar()).toEqual(['—', 'OP 10 ORN Tornalama', 'OP 20 ORN Frezeleme']);
  await hucreYaz(page, 'OP 20 ORN Frezeleme', 'Tab');
  // Makine: adımın istasyonundaki makineler.
  expect(await basliklar()).toEqual(['—', 'ORN-FRZ-1']);
  await page.keyboard.press('Tab');
  // Üreten: adımın tek adayı kendiliğinden seçili, liste yalnız o.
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
  await hucreYaz(page, 'ORN-UE-7 ORN Flanş', 'Enter');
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
  await ac('/uretim-emirleri?gorunum=akis');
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
  await ac('/uretim-emirleri?gorunum=akis');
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
  await ac('/uretim-emirleri?gorunum=akis');
  const tablo = page.getByRole('table', { name: 'Üretim akışı' });
  await expect(tablo.getByText('5 Ara 2026 10:40').first()).toBeVisible();
  for (const [zaman, gorur] of [['5 Ara 2026 10:40', elle], ['5 Ara 2026 10:30', terminal]] as const) {
    await expect(tablo.getByRole('button', { name: `Düzelt: ${zaman} Sağlam` })).toHaveCount(gorur ? 1 : 0);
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
