import type { Locator, Page } from '@playwright/test';
import { expect, test } from './ortak.ts';

// 5205: bilgisayarda liste sayfalarının üst alanı incedir, liste ilk ekranda yukarıda başlar; hiçbir özet sayısı gizlenmez ve kesilmez.
// Tablet ve telefon düzeni değişmez.
test.use({ hesap: 'ornek.yonetici' });

const genisMi = (page: Page) => (page.viewportSize()?.width ?? 0) >= 1024;

// Üst çubuğun altından ilk satıra kadar en çok kaç piksel. Eski düzende 324 ile 580 arasındaydı.
const SAYFALAR: { yol: string; enCok: number; sekme?: string }[] = [
  { yol: '/arkon/uretim?bolum=tablo', enCok: 300 },
  { yol: '/stok', enCok: 345 },
  { yol: '/stok/depo', enCok: 345 },
  { yol: '/stok/malzemeler', enCok: 375 },
  // Sonradan gelen sekme de ölçüye girer (5631).
  { yol: '/kalite-merkezi', enCok: 345, sekme: 'Bakılacak işler' },
  { yol: '/uretim-emirleri', enCok: 285 },
  { yol: '/satin-alma/talepler', enCok: 295 },
  { yol: '/musteri-tedarikci', enCok: 305 },
];
// Kayıt kuran öteki testler uzun adlı iş merkezi bırakır; iki örnek merkez kalsın ki sonuç koşu sırasına bağlı olmasın (sığmayan seçim alta iner).
async function ornekMerkezler(page: Page): Promise<void> {
  await page.route('**/api/arkon/belgeler/kv/plant', async (r) => {
    const cevap = await r.fetch(), govde = await cevap.json();
    const v = govde.belge?.govde?.v;
    if (Array.isArray(v?.wcs)) v.wcs = v.wcs.filter((m: { id: string }) => m.id.startsWith('ORN-'));
    await r.fulfill({ response: cevap, json: govde });
  });
}

for (const { yol, enCok, sekme } of SAYFALAR) {
  test(`${yol}: ilk satır yukarıda başlar, sayfa yana taşmaz`, async ({ page, ac }) => {
    test.skip(!genisMi(page), 'yalnız bilgisayar düzeni');
    await ornekMerkezler(page);
    if (sekme) await page.route('**/api/stok/bakilacak-isler', (r) => r.fulfill({ json: { zaman: null, guncel: false, satirSayisi: 0, satirlar: [] } }));
    await ac(yol);
    if (sekme) await expect(page.getByRole('tab', { name: sekme })).toBeVisible();
    const satir = page.locator('.tc-kabuk-icerik tbody tr').filter({ visible: true }).first();
    await expect(satir).toBeVisible();
    await expect.poll(async () => {
      const [s, u] = await Promise.all([satir.boundingBox(), page.locator('.tc-kabuk-ust').boundingBox()]);
      return Math.round((s?.y ?? Infinity) - ((u?.y ?? 0) + (u?.height ?? 0)));
    }).toBeLessThanOrEqual(enCok);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });
}

// Menü daralırken satır kayar; üst üste iki ölçü aynıysa yerindedir.
async function duran(satir: Locator): Promise<number> {
  let y = NaN;
  await expect.poll(async () => { const once = y; y = (await satir.boundingBox())?.y ?? NaN; return y === once; }).toBe(true);
  return y;
}

// 5631: Bakılacak işler sekmesi listesi okununca, sayfadan sonra gelir. Geldiğinde liste yerinden oynamaz; 1200 ve üstünde
// düğmeler sekme satırındadır.
for (const en of [1024, 1100, 1200, 1280]) for (const menu of ['acik', 'dar'] as const) {
  test(`Kalite Merkezi, ${String(en)}, menü ${menu === 'dar' ? 'dar' : 'açık'}: sonradan gelen sekme listeyi aşağı itmez`, async ({ page, ac }) => {
    test.skip(!genisMi(page), 'yalnız bilgisayar düzeni');
    await page.setViewportSize({ width: en, height: 800 });
    let birak = (): void => undefined;
    const bekle = new Promise<void>((r) => { birak = r; });
    await page.route('**/api/stok/bakilacak-isler', async (r) => { await bekle; await r.fulfill({ json: { zaman: null, guncel: false, satirSayisi: 0, satirlar: [] } }); });
    const satirlar = page.locator('.tc-kabuk-icerik tbody tr').filter({ visible: true });
    const sekme = page.getByRole('tab', { name: 'Bakılacak işler' });
    // Açılış ağın durulmasını bekler; tutulan istek bırakılmadan bitmez.
    const acilis = ac('/kalite-merkezi');
    await expect(satirlar.first()).toBeVisible();
    if (menu === 'dar') await page.getByRole('button', { name: 'Menüyü daralt' }).click();
    await expect(page.locator('.tc-kabuk[data-menu-dar]')).toHaveCount(menu === 'dar' ? 1 : 0);
    await expect(sekme).toHaveCount(0);
    const once = await duran(satirlar.first());
    birak();
    await acilis;
    await expect(sekme).toBeVisible();
    const [satir, s, d] = await Promise.all([satirlar.first(), sekme, page.getByRole('button', { name: 'Büyük yazı' })].map(async (x) => (await x.boundingBox())!));
    expect(Math.abs(satir!.y - once), 'liste yerinde').toBeLessThanOrEqual(1);
    if (en >= 1200) expect(Math.abs(d!.y + d!.height / 2 - s!.y - s!.height / 2), 'aynı satır').toBeLessThan(12);
  });
}

// Gece "Vardiya dışı" yazar, vardiya saatinde ad ve saat aralığı: metin testte yazılır ki koşu saatine bağlı kalmasın.
test('Üretim: vardiya saatinde de iş merkezi seçimi sekme satırında kalır', async ({ page, ac }) => {
  test.skip(!genisMi(page), 'yalnız bilgisayar düzeni');
  await ornekMerkezler(page);
  await ac('/arkon/uretim');
  const saat = page.locator('.tc-uh-merkez-saat .tc-ay-saat small');
  await expect(saat).toBeVisible();
  await saat.evaluate((e) => { e.textContent = 'Vardiya Örnek Gündüz · 08:00 – 16:00'; });
  const [sekme, tesis] = await Promise.all([page.locator('.tc-uh-merkez-sol > .tc-sekmeler').boundingBox(), page.locator('.tc-uh-merkez-tesis').boundingBox()]);
  expect(Math.abs(tesis!.y - sekme!.y), 'aynı satır').toBeLessThan(12);
});

test('Üretim özetinde uzun sayılar ve büyük yazı kesilmez', async ({ page, ac }) => {
  test.skip(!genisMi(page), 'yalnız bilgisayar düzeni');
  await ac('/arkon/uretim?bolum=tablo');
  const ozet = page.getByRole('group', { name: 'Üretim özeti' });
  await expect(ozet.getByRole('button')).toHaveCount(7);
  await ozet.locator('b').evaluateAll((l) => { for (const e of l) e.textContent = '1.340 / 1.500'; });
  for (const [en, yazi] of [[1024, 100], [1280, 100], [1280, 130]] as const) {
    await page.setViewportSize({ width: en, height: 800 });
    await page.evaluate((y) => { document.documentElement.style.fontSize = `${String(y)}%`; }, yazi);
    const kesik = await ozet.evaluate((o) => {
      const sinir = o.getBoundingClientRect().right;
      return [...o.querySelectorAll('button')].filter((d) => d.getBoundingClientRect().right > sinir + 1 || [...d.querySelectorAll('span, b, small')]
        .some((e) => e.getBoundingClientRect().right > d.getBoundingClientRect().right + 1 || e.getBoundingClientRect().bottom > d.getBoundingClientRect().bottom + 1)).map((d) => d.textContent);
    });
    expect(kesik, `${String(en)} piksel, yazı %${String(yazi)}`).toEqual([]);
  }
});

test('sabit işlem sütununun solan kenarı sona kaydırılınca kalkar', async ({ page, ac }) => {
  test.skip(!genisMi(page), 'yalnız bilgisayar düzeni');
  await page.setViewportSize({ width: 1024, height: 800 });
  await ac('/stok/malzemeler');
  const kap = page.locator('.tc-tablo-kap[data-kaydir]').first();
  const solma = () => kap.locator('tbody .tc-tablo-sabit-sag').first().evaluate((h) => getComputedStyle(h, '::before').content !== 'none');
  await expect.poll(solma).toBe(true);
  await kap.evaluate((k) => { k.scrollLeft = k.scrollWidth; });
  await expect.poll(solma).toBe(false);
  await kap.evaluate((k) => { k.scrollLeft = 0; });
  await expect.poll(solma).toBe(true);
});

test('Üretim Emirleri: bilgisayarda düğme sekme satırındadır; tablet ve telefonda başlık yerindedir', async ({ page, ac }) => {
  await ac('/uretim-emirleri');
  const dugme = page.getByRole('button', { name: 'Yeni üretim emri' });
  await expect(dugme).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Üretim Emirleri', level: 2 })).toHaveCount(genisMi(page) ? 0 : 1);
  if (!genisMi(page)) return;
  const [d, s] = await Promise.all([dugme.boundingBox(), page.getByRole('tab', { name: /Açık emirler/ }).boundingBox()]);
  expect(Math.abs((d!.y + d!.height / 2) - (s!.y + s!.height / 2)), 'aynı satır').toBeLessThan(12);
});

test('Müşteriler ve Tedarikçiler: bilgisayar ve tablette tablo satırı; telefonda kısa kayıt', async ({ page, ac }) => {
  await ac('/musteri-tedarikci');
  const kap = page.locator('.tc-kabuk-icerik .tc-tablo-kap').first();
  await expect(kap.locator('tbody tr').first()).toBeVisible();
  if ((page.viewportSize()?.width ?? 0) >= 768) await expect(kap).not.toHaveAttribute('data-kip', 'kart');
  else {
    await expect(kap).toHaveAttribute('data-kip', 'kart');
    await expect(kap.locator('tbody tr').first()).toHaveAttribute('data-kisa', /kapali|tam/);
  }
});

for (const gorunum of ['sahipsiz', 'defter']) {
  test(`Malzemeler, ${gorunum} görünümü: uzun açıklama dar sütuna sıkışmaz`, async ({ page, ac }) => {
    test.skip(!genisMi(page), 'yalnız bilgisayar düzeni');
    await ac(`/stok/malzemeler?gorunum=${gorunum}`);
    const aciklama = page.locator('.tc-stok-aciklama');
    await expect(aciklama).toBeVisible();
    for (const en of [1280, 1440]) {
      await page.setViewportSize({ width: en, height: 800 });
      expect(await aciklama.evaluate((e) => Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight))), `${String(en)} pikselde satır`).toBeLessThanOrEqual(2);
    }
  });
}

test('Müşteriler ve Tedarikçiler: uzun unvan tabloyu yana kaydırmaz', async ({ page, ac }) => {
  test.skip(!genisMi(page), 'yalnız bilgisayar düzeni');
  await page.route(/\/api\/musteri-tedarikci\/firma-listesi$/, async (r) => {
    const c = await r.fetch();
    const g = (await c.json()) as { firmalar: { ad: string; aktif: boolean }[] };
    const ilk = g.firmalar.find((f) => f.aktif);
    if (ilk) ilk.ad = '00 ORNEK Uzun Unvanlı Makina Metal Kaplama Isıl İşlem Sanayi ve Dış Ticaret Limited Şirketi';
    await r.fulfill({ response: c, json: g });
  });
  await ac('/musteri-tedarikci');
  const uzun = page.locator('.tc-mt-firma', { hasText: 'ORNEK Uzun Unvanlı' });
  await expect(uzun).toBeVisible();
  const kap = (await page.locator('.tc-kabuk-icerik .tc-tablo-kap').first().boundingBox())!;
  const telefon = (await page.getByRole('columnheader', { name: /^Telefon/ }).boundingBox())!;
  expect(telefon.x + telefon.width, 'Telefon sütunu kaydırmadan görünür').toBeLessThanOrEqual(kap.x + kap.width + 1);
});

// 5212: NC hazırlığı başlamış emirde çip sayısı artar; Hazırlık sütunu yine sağa sabit düğmelerin altına girmez.
test('emir adımlarında çok eksik çip varken Hazırlık sütunu düğmelerin altında kalmaz', async ({ page, ac }) => {
  test.skip(!genisMi(page), 'yalnız geniş tablo');
  await page.route(/\/api\/adimli-emirler\/\d+\/adim-durumu(\?|$)/, async (r) => {
    const c = await r.fetch();
    const g = (await c.json()) as { adimlar?: { maddeler: { madde: string; hal: string; ham: string }[] }[] };
    for (const m of (g.adimlar ?? []).flatMap((a) => a.maddeler)) if (['cnc', 'takim-hazirla', 'cizim'].includes(m.madde)) m.hal = m.ham = 'eksik';
    await r.fulfill({ response: c, json: g });
  });
  await ac('/uretim-emirleri');
  await page.getByRole('table', { name: 'Üretim emirleri' }).getByRole('link', { name: /^MM-ORN-00002/ }).first().click();
  const cipler = page.getByRole('group', { name: 'OP 20 eksik hazırlık' });
  await expect(cipler).toBeVisible();
  expect(await cipler.getByRole('button').count()).toBeGreaterThanOrEqual(5);
  const tablo = page.getByRole('table', { name: 'Adımlar ve hazırlık' });
  const pay = await tablo.evaluate((t) => (t.querySelector('th[data-sutun="islem"]')?.getBoundingClientRect().left ?? -Infinity) - (t.querySelector('th[data-sutun="hazirlik"]')?.getBoundingClientRect().right ?? Infinity));
  expect(pay, 'Hazırlık ile düğmeler arasındaki boşluk').toBeGreaterThanOrEqual(-1);
});
