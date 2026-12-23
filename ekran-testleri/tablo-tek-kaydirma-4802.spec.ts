import type { Page } from '@playwright/test';
import { expect, test } from './ortak.ts';

// 4802: ortak kayan tablo yalnız yana kayar, yukarı aşağı sayfa kayar. Başlık görünen alanın üstünde, sağdaki işlem sütunu yerinde,
// yatay kaydırma çubuğu görünen alanın altında kalır. Örnek veri az olduğundan işler cevabındaki satırlar çoğaltılır.
// Playwright kaydırma çubuklarını gizler; çubuk da sınandığı için burada görünür bırakılır.
test.use({
  hesap: 'ornek.yonetici',
  launchOptions: [async ({ launchOptions }, kullan) => { await kullan({ ...launchOptions, ignoreDefaultArgs: ['--hide-scrollbars'] }); }, { scope: 'worker' }],
});

const TABLO = 'Bekleyen depo işleri';

async function uzunListe(page: Page): Promise<void> {
  await page.route('**/api/stok/isler', async (r) => {
    const c = await r.fetch();
    const g = await c.json() as { satirlar: { anahtar: string }[] };
    const ornek = g.satirlar;
    g.satirlar = Array.from({ length: 60 }, (_, i) => ({ ...ornek[i % ornek.length], anahtar: `ORN-${String(i)}` }));
    await r.fulfill({ response: c, json: g });
  });
}

const olc = (page: Page) => page.locator('main.tc-kabuk-icerik').evaluate((m, ad) => {
  const tablo = m.querySelector(`table[aria-label="${ad}"]`)!;
  const kap = tablo.closest<HTMLElement>('.tc-tablo-kap')!;
  // Kapalı menü paneli (details) görünmez ama kutusu ölçülür; checkVisibility onu ayırır.
  const kayar = [...m.querySelectorAll('*')].filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1 && e.checkVisibility()).map((e) => e.className);
  const alan = m.getBoundingClientRect();
  const satir = [...tablo.querySelectorAll('tbody tr')].find((s) => s.getBoundingClientRect().top > alan.top + 100)!;
  return {
    icKayan: kayar, sayfa: m.scrollTop, yana: kap.scrollLeft,
    baslik: Math.round((tablo.querySelector('thead th')?.getBoundingClientRect().top ?? -1) - alan.top),
    islem: Math.round(kap.getBoundingClientRect().right - satir.lastElementChild!.getBoundingClientRect().right),
    cubukAlti: kap.hasAttribute('data-yan-cubuk') ? Math.round(alan.bottom - kap.querySelector('.tc-tablo-yan-cubuk')!.getBoundingClientRect().bottom) : null,
  };
}, TABLO);

test('uzun depo işleri listesinde yalnız sayfa dikey kayar; başlık, işlem sütunu ve yatay çubuk görünür kalır', async ({ page, ag, ac }) => {
  await uzunListe(page);
  await ac('/stok');
  const tablo = page.getByRole('table', { name: TABLO });
  await expect(tablo.locator('tbody tr')).toHaveCount(60);
  const en = page.viewportSize()?.width ?? 0;
  await page.mouse.move(en / 2, (page.viewportSize()?.height ?? 0) - 160);
  await page.mouse.wheel(0, 1500);
  await expect.poll(async () => (await olc(page)).sayfa).toBeGreaterThan(1000);
  const asagi = await olc(page);
  expect(asagi.icKayan, 'sayfanın içinde ikinci dikey kaydırma').toEqual([]);
  // Telefonda liste karttır: başlık ve yatay kaydırma yoktur.
  if (en >= 768) {
    expect(asagi.baslik, 'başlık sayfanın üst kenarına yapışmadı').toBe(0);
    expect(asagi.cubukAlti, 'yatay çubuk görünen alanın altında değil').toBe(0);
    await page.mouse.wheel(300, 0);
    await expect.poll(async () => (await olc(page)).yana).toBe(300);
    const yana = await olc(page);
    expect(yana.baslik).toBe(0);
    if (en >= 1024) expect(yana.islem, 'işlem sütunu yerinden oynadı').toBeLessThanOrEqual(1);
    expect(await page.locator('.tc-tablo-yan-cubuk > div').evaluate((e) => e.scrollLeft)).toBe(300);
  }
  expect(ag.hatalar).toEqual([]);
});

test('penceredeki kayan tablo da kendi içinde dikey kaymaz; pencere kayar', async ({ page, ag, ac }) => {
  await ac('/stok?pencere=istekler');
  const kap = page.getByRole('dialog').locator('.tc-tablo-kap[data-kaydir]').first();
  await expect(kap.locator('tbody tr').first()).toBeVisible();
  expect(await kap.evaluate((e) => ({ tasma: getComputedStyle(e).overflowY, sinir: getComputedStyle(e).maxHeight }))).toEqual({ tasma: 'clip', sinir: 'none' });
  expect(ag.hatalar).toEqual([]);
});

test('tek eksenli kırpmayı bilmeyen tarayıcıda başlık uzun listede yine yerinde kalır', async ({ page, ag, ac }) => {
  test.skip((page.viewportSize()?.width ?? 0) < 768, 'telefonda liste karttır, başlık yoktur');
  // Eski tarayıcı `clip`i `hidden` hesaplar; aynı sonuç burada daha öncelikli bir kuralla kurulur.
  await page.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      const s = document.createElement('style');
      s.textContent = ':root .tc-tablo-kap[data-kaydir]:not([data-ic-kayar]) { overflow-y: hidden; }';
      document.head.append(s);
    });
  });
  await uzunListe(page);
  await ac('/stok');
  const tablo = page.getByRole('table', { name: TABLO });
  await expect(tablo.locator('tbody tr')).toHaveCount(60);
  const sonuc = await tablo.evaluate((t) => {
    const kap = t.closest<HTMLElement>('.tc-tablo-kap')!;
    kap.scrollTop = 600;
    return { kaydi: kap.scrollTop, baslik: Math.round(t.querySelector('thead th')!.getBoundingClientRect().top - kap.getBoundingClientRect().top) };
  });
  expect(sonuc.kaydi).toBe(600);
  expect(sonuc.baslik).toBeLessThanOrEqual(1);
  expect(ag.hatalar).toEqual([]);
});
