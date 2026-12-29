import type { Locator, Page } from '@playwright/test';
import { kalabalikCevap, ornekAdimlar, ornekCizelge } from './canli-ornek.ts';
import { expect, tasmaOlc, test, yazi130 } from './ortak.ts';
import { tasmaOlc as darOlc } from './tasma.ts';

// 5338: Üretim > Canlı. Kalabalık duvar her ölçüde yana taşmaz, uzun ad ve neden kartı bozmaz; ayrıntı da taşmaz. Cevap ORN- sahtedir.
test.use({ hesap: 'ornek.yonetici' });

async function duvar(page: Page, ac: (yol: string) => Promise<void>) {
  await page.route('**/api/arkon/uretim-panosu', (r) => r.fulfill({ json: kalabalikCevap() }));
  await page.route('**/api/arkon/uretim-panosu/makineler/*', (r) => r.fulfill({ json: ornekCizelge }));
  await page.route('**/api/arkon/uretim-panosu/isler/*', (r) => r.fulfill({ json: ornekAdimlar(Number(r.request().url().split('/').at(-1))) }));
  await ac('/arkon/uretim');
  const b = page.getByRole('region', { name: 'Canlı üretim' });
  await expect(b.getByRole('region', { name: 'Makineler' }).getByRole('button')).toHaveCount(21, { timeout: 20_000 });
  return b;
}
// Kartın içinden dışarı taşan ya da kartın altında kalan yazı.
const kartTasmasi = (page: Page) => page.locator('.tc-cn-kart').evaluateAll((l) => l.flatMap((k) => {
  const s = k.getBoundingClientRect();
  return [...k.querySelectorAll('*')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > s.right + 1 || r.bottom > s.bottom + 1); }).map((e) => `${k.getAttribute('aria-label')?.slice(0, 20) ?? ''}: ${e.className}`);
}));

// Pencerenin içinde sağa taşan parça: pencere kendisi kaydığı için sayfanın taşması bunu göstermez.
const icTasmasi = (p: Locator) => p.locator('.tc-cn-ay').evaluate((a) => {
  const sag = a.getBoundingClientRect().right + 1;
  return [...a.querySelectorAll('*')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > sag; }).map((e) => String(e.getAttribute('class') ?? e.tagName));
});

// Telefonda ipucu yoktur: kesilen yazı hiç okunamaz.
const kesilen = async (page: Page) => page.viewportSize()!.width < 768 ? (await darOlc(page)).kirpilan : [];

test('duvar ve ayrıntı taşmaz, geniş ve sık düzende', async ({ page, ac, ag }) => {
  const b = await duvar(page, ac);
  const genis = page.viewportSize()!.width;
  // 1048 ve 985: 1280'in yakınlaştırılmış hâlleri.
  for (const en of genis === 1280 ? [1280, 1048, 985] : [genis]) {
    await page.setViewportSize({ width: en, height: 800 });
    expect((await tasmaOlc(page)).belge, `${String(en)} yatay taşma`).toBeLessThanOrEqual(0);
    expect(await kartTasmasi(page), `${String(en)} kart taşması`).toEqual([]);
  }
  expect(await kesilen(page), 'kesilen yazı').toEqual([]);
  if (genis >= 768) {
    await b.getByRole('button', { name: 'Sık' }).click();
    expect(await kartTasmasi(page), 'sık kart taşması').toEqual([]);
    await b.getByRole('button', { name: 'Geniş' }).click();
  }
  await b.getByRole('button', { name: /^ORN-CNC-03/ }).click();
  const p = page.getByRole('dialog', { name: /ORN-CNC-03/ });
  await expect(p.getByRole('region', { name: 'İş emrinin adımları' }).getByRole('listitem')).toHaveCount(5);
  await expect(p.getByRole('region', { name: 'Bugünün çizelgesi' })).toContainText('sürüyor');
  expect((await tasmaOlc(page)).belge, 'pencerede yatay taşma').toBeLessThanOrEqual(0);
  expect(await icTasmasi(p), 'makine ayrıntısının içi').toEqual([]);
  await p.getByRole('button', { name: /ORN Kişi 3/ }).click();
  const k = page.getByRole('dialog', { name: 'ORN Kişi 3' });
  await expect(k.getByText('Çizelge makineye aittir')).toBeVisible();
  expect(await icTasmasi(k), 'kişi ayrıntısının içi').toEqual([]);
  expect(await kesilen(page), 'pencerede kesilen yazı').toEqual([]);
  expect((await tasmaOlc(page)).belge, 'kişi penceresinde yatay taşma').toBeLessThanOrEqual(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(ag.yazmalar.filter((y) => !y.startsWith('POST /api/arkon/iletiler'))).toEqual([]);
});

test('yazı %130 iken duvar ve ayrıntı taşmaz', async ({ page, ac }) => {
  await yazi130(page);
  const b = await duvar(page, ac);
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  expect(await kartTasmasi(page)).toEqual([]);
  expect(await kesilen(page), 'kesilen yazı').toEqual([]);
  await b.getByRole('button', { name: /^ORN-CNC-03/ }).click();
  await expect(page.getByRole('dialog', { name: /ORN-CNC-03/ }).getByRole('listitem').first()).toBeVisible();
  expect((await tasmaOlc(page)).belge, 'pencerede yatay taşma').toBeLessThanOrEqual(0);
});

// Atölye televizyonu: 20 makine, 1 istasyon ve çalışan kişiler kaydırmadan sığar.
test('tam ekran televizyon ölçülerinde kaydırmadan sığar; süzgeç ve arama orada uygulanmaz, çıkınca geri gelir', async ({ page, ac }, bilgi) => {
  test.skip(bilgi.project.name !== 'g1280', 'pencere boyu testin kendisinde');
  const b = await duvar(page, ac);
  const kap = page.locator('.tc-ay-tv-kap[data-tv]');
  for (const [en, boy] of [[1280, 800], [1366, 768], [1920, 1080]] as const) {
    await page.setViewportSize({ width: en, height: boy });
    await b.getByRole('button', { name: 'Tam ekran', exact: true }).click();
    await expect(kap).toBeVisible();
    const yer = `${String(en)}x${String(boy)}`;
    await expect.poll(() => kap.evaluate((k) => [k.scrollHeight - k.clientHeight, k.scrollWidth - k.clientWidth].map((x) => Math.max(0, x))), { message: `${yer} kaydırma` }).toEqual([0, 0]);
    expect(await kartTasmasi(page), `${yer} kart taşması`).toEqual([]);
    // Çağrı zili ve istasyon adı kodun satırını büyütmez: sıranın kartları aynı boyda kalır.
    expect(new Set(await b.getByRole('region', { name: 'Makineler' }).locator('.tc-cn-ust').evaluateAll((l) => l.map((x) => (x as HTMLElement).offsetHeight))).size, `${yer} kod satırı`).toBe(1);
    await b.getByRole('button', { name: 'Tam ekrandan çık' }).click();
    await expect(kap).toHaveCount(0);
  }
  await b.getByRole('group', { name: 'Duruma göre süz' }).getByRole('button', { name: /Duran/ }).click();
  await b.getByRole('textbox', { name: 'Canlı ekranda ara' }).or(b.getByRole('searchbox', { name: 'Canlı ekranda ara' })).fill('ORN-CNC');
  const suzulen = await page.locator('.tc-cn-kart').count();
  expect(suzulen).toBeLessThan(21);
  await b.getByRole('button', { name: 'Tam ekran', exact: true }).click();
  await expect(b.getByRole('region', { name: 'Makineler' }).locator('.tc-cn-kart')).toHaveCount(21);
  await expect(b.getByRole('region', { name: 'Makineler' }).getByRole('button', { disabled: false })).toHaveCount(0);
  await b.getByRole('button', { name: 'Tam ekrandan çık' }).click();
  await expect(page.locator('.tc-cn-kart')).toHaveCount(suzulen);
});
