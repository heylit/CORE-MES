import type { Locator, Page } from '@playwright/test';
import { expect, test } from './ortak.ts';
import { ciftCizgiler } from './tablo-cizgi-olcu.ts';

// 4709: ortak tablo Adım durumu matrisinin düzeninde çizilir. Sayı okunur kalır (kesilmez, bölünmez), durum yalnız renkle verilmez,
// telefonda kart kipi kalır, kâğıtta çizgi basılmaz.
test.use({ hesap: 'ornek.yonetici' });

// Rakam dizisi iki satıra bölünmüş ya da taşıp gizlenmiş hücrelerin metni.
const bozukSayilar = (kap: Locator) => kap.evaluate((k) => [...k.querySelectorAll<HTMLElement>('tbody td')].filter((h) => {
  // Rakamsız metin sayılmaz: uzun kişi adı bilerek kesilir, tamamı ipucundadır (5047).
  if ([h, ...h.querySelectorAll<HTMLElement>('*')].some((q) => /\d/.test(q.textContent ?? '') && q.clientWidth > 1 && q.scrollWidth > q.clientWidth + 1 && ['hidden', 'clip'].includes(getComputedStyle(q).overflowX))) return true;
  const gezgin = document.createTreeWalker(h, NodeFilter.SHOW_TEXT);
  for (let n = gezgin.nextNode(); n; n = gezgin.nextNode()) {
    for (const p of (n.textContent ?? '').matchAll(/\d[\d.,]*/g)) {
      const a = document.createRange();
      a.setStart(n, p.index); a.setEnd(n, p.index + p[0].length);
      if (new Set([...a.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top))).size > 1) return true;
    }
  }
  return false;
}).map((h) => h.textContent));

// Yazının kendi zeminiyle karşıtlığı: üst üste binen yarı saydam zeminler tuvalde birleştirilir.
const karsitlik = (rozet: Locator) => rozet.evaluate((r) => {
  const tuval = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  const zincir: Element[] = [];
  for (let e: Element | null = r; e; e = e.parentElement) zincir.unshift(e);
  const boya = (renk: string) => { tuval.fillStyle = renk; tuval.fillRect(0, 0, 1, 1); };
  const parlaklik = () => {
    const [a = 0, b = 0, c = 0] = [...tuval.getImageData(0, 0, 1, 1).data].map((v) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * a + 0.7152 * b + 0.0722 * c;
  };
  for (const e of zincir) boya(getComputedStyle(e).backgroundColor);
  const zemin = parlaklik();
  boya(getComputedStyle(r).color);
  const yazi = parlaklik();
  return (Math.max(zemin, yazi) + 0.05) / (Math.min(zemin, yazi) + 0.05);
});

async function cekler(page: Page, ac: (yol: string) => Promise<void>): Promise<Locator> {
  await ac('/finans/cekler');
  const kap = page.locator('.tc-tablo-kap').filter({ has: page.getByRole('table', { name: 'Takipteki çek ve senetler' }) });
  await expect(kap.locator('tbody tr[data-satir]').first()).toBeVisible();
  return kap;
}

test('para ve durum: tutar kesilmez, durum yazısıyla hücreyi doldurur, iki temada okunur', async ({ page, ag, ac }) => {
  const kap = await cekler(page, ac);
  expect(await bozukSayilar(kap)).toEqual([]);
  const durum = kap.locator('td[data-sutun="durum"]').first();
  const rozet = durum.locator('.tc-rozet');
  await expect(rozet).toHaveText(/\S/);
  await expect(rozet).toHaveCSS('text-transform', 'none');
  if ((page.viewportSize()?.width ?? 0) >= 1280) {
    const [h, r] = await Promise.all([durum.boundingBox(), rozet.boundingBox()]);
    expect((h?.width ?? 0) - (r?.width ?? 0), 'rozet hücreyi doldurur').toBeLessThanOrEqual(12);
    // İki rozetli durum: rozetler kendi boyunda yan yana kalır, hiçbiri hücreyi doldurmaz.
    const ikili = await durum.evaluate((d) => {
      const kopya = d.querySelector('.tc-rozet')!.cloneNode(true) as Element;
      d.append(kopya);
      const duzen = [...d.querySelectorAll('.tc-rozet')].map((x) => getComputedStyle(x).display);
      kopya.remove();
      return duzen;
    });
    expect(ikili).toEqual(['inline-flex', 'inline-flex']);
  } else if ((page.viewportSize()?.width ?? 0) < 768) {
    await expect(kap).toHaveAttribute('data-kip', 'kart');
  }
  for (const tema of ['light', 'dark']) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, tema);
    for (const x of await kap.locator('td[data-durum] .tc-rozet').all()) expect(await karsitlik(x), `${tema}: ${await x.innerText()}`).toBeGreaterThanOrEqual(4.5);
  }
  expect(ag.hatalar).toEqual([]);
});

test('miktar bölünmez', async ({ page, ag, ac }) => {
  await page.route(/\/api\/stok\/malzemeler\?/, async (r) => {
    const c = await r.fetch();
    const g = await c.json() as { satirlar: object[] };
    await r.fulfill({ response: c, json: { ...g, satirlar: g.satirlar.map((s) => ({ ...s, serbest: '1234567.891', toplam: '1234567.891' })) } });
  });
  await ac('/stok/malzemeler');
  const kap = page.locator('.tc-tablo-kap').filter({ has: page.getByRole('table', { name: 'Malzeme stokları', exact: true }) });
  await expect(kap.locator('td[data-sutun="serbest"]').first()).toContainText('1.234.567');
  expect(await bozukSayilar(kap)).toEqual([]);
  expect(ag.hatalar).toEqual([]);
});

test('kişi adı harf harf kırılmaz: sığmayan tablo kart olur', async ({ page, ag, ac }) => {
  await ac('/ik/personel');
  const adlar = page.locator('.tc-tablo-kap td .tc-ik-kisi-ad b');
  await expect(adlar.first()).toBeVisible();
  // Sütunlar geç gelen veriyle daralır; ölçü, sayfa durulunca alınır.
  await page.waitForLoadState('networkidle');
  if ((page.viewportSize()?.width ?? 0) < 1024) await expect(page.locator('.tc-tablo-kap[data-kip="kart"] .tc-ik-kisi-ad b').first()).toBeVisible();
  const kirik = await adlar.evaluateAll((l) => l.filter((b) => {
    const a = document.createRange();
    a.selectNodeContents(b);
    return new Set([...a.getClientRects()].map((r) => Math.round(r.top))).size > (b.textContent ?? '').trim().split(/\s+/).length;
  }).map((b) => b.textContent));
  expect(kirik).toEqual([]);
  expect(ag.hatalar).toEqual([]);
});

const secimSayfalari = [
  { ne: 'yana kayan tablo', olcu: '[data-kaydir]', git: async (_: Page, ac: (yol: string) => Promise<void>) => { await ac('/stok/malzemeler'); } },
  {
    ne: 'sığan tablo', olcu: '[data-olcer]', git: async (page: Page, ac: (yol: string) => Promise<void>) => {
      // Seçim kutulu, yana kaymayan tablo: ayar sayfasında bölüm listesi yer tuttuğundan 1440'ta sığar.
      await page.setViewportSize({ width: 1440, height: 800 });
      const kayit = (kimlik: number) => ({
        tur: 'fason', kimlik, no: `ORN-MK-011${String(kimlik)}`, zaman: '2025-12-20T08:00:00.000Z', siparisNo: 'ORN-SA-0042', firma: 'ORN Kaplama', malzeme: 'ORN flanş',
        birim: 'adet', simdi: '5', dogru: '2', siparis: { satirId: 7, miktar: '10', teslim: '7.5' }, kalan: null, faturali: false, kapali: false, elleNedeni: null,
      });
      await page.route('**/api/stok/eski-kayitlar', (r) => r.fulfill({ json: { kayitlar: [kayit(1), kayit(2)], toplam: 2 } }));
      await ac('/ayarlar?bolum=bakim&konu=eski-kayitlar');
    },
  },
];
for (const { ne, olcu, git } of secimSayfalari) {
  test(`seçili satır üzerine gelince seçili rengini korur: ${ne}`, async ({ page, ag, ac }) => {
    test.skip((page.viewportSize()?.width ?? 0) < 1280, 'fareyle üzerine gelme geniş ekrandadır');
    await git(page, ac);
    const kap = page.locator(`.tc-tablo-kap${olcu}:not([data-kip])`).filter({ has: page.locator('tbody input[type="checkbox"]') }).first();
    const [satir, oteki] = [kap.locator('tbody tr[data-satir]').nth(0), kap.locator('tbody tr[data-satir]').nth(1)];
    const zemin = (s: Locator) => s.locator('td').nth(1).evaluate((h) => getComputedStyle(h).backgroundColor);
    const uzak = () => page.mouse.move(0, 0);
    await satir.getByRole('checkbox').first().check();
    await expect(satir).toHaveAttribute('data-secili', '');
    await expect(oteki).not.toHaveAttribute('data-secili');
    await uzak();
    const [secili, bos] = [await zemin(satir), await zemin(oteki)];
    expect(secili).not.toBe(bos);
    await oteki.locator('td').nth(1).hover();
    await expect.poll(() => zemin(oteki), 'seçili olmayan satır üzerine gelince renklenir').not.toBe(bos);
    await satir.locator('td').nth(1).hover();
    await expect.poll(() => zemin(oteki)).toBe(bos);
    expect(await zemin(satir)).toBe(secili);
    expect(ag.hatalar).toEqual([]);
  });
}

test('sabit işlem sütunu tek çizgiyle ayrılır; kimlik çizgisi kayarken de kalın', async ({ page, ag, ac }) => {
  test.skip((page.viewportSize()?.width ?? 0) < 1280, 'tablo kipi geniş ekrandadır');
  await ac('/stok/malzemeler');
  const kap = page.locator('.tc-tablo-kap').filter({ has: page.getByRole('table', { name: 'Malzeme stokları', exact: true }) });
  const satir = kap.locator('tbody tr[data-satir]').first();
  await expect(satir.locator('.tc-tablo-sabit-sag')).toHaveCSS('border-left-width', '1px');
  expect(await ciftCizgiler(kap)).toEqual([]);
  const kimlik = satir.locator('td[data-kimlik]');
  await expect(kimlik).toHaveCSS('border-right-width', '2px');
  await kap.evaluate((k) => { k.scrollLeft = k.scrollWidth; });
  await expect(kimlik).toBeInViewport();
  expect(ag.hatalar).toEqual([]);
});

test('çerçeve ve başlık şeridi yalnız ekranda; yazdırmada tablo sade kalır', async ({ page, ag, ac }) => {
  test.skip((page.viewportSize()?.width ?? 0) < 1280, 'tablo kipi geniş ekrandadır');
  const kap = await cekler(page, ac);
  const baslik = kap.locator('thead th').first();
  await expect(kap).toHaveCSS('border-top-width', '1px');
  await expect(baslik).toHaveCSS('background-image', /gradient/);
  await page.emulateMedia({ media: 'print' });
  await expect(kap).toHaveCSS('border-top-width', '0px');
  await expect(baslik).toHaveCSS('background-image', 'none');
  await expect(kap.locator('tbody td').first()).toHaveCSS('border-right-width', '0px');
  expect(ag.hatalar).toEqual([]);
});
