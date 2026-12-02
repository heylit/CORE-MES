import { expect, test } from './ortak.ts';

// 4073: Takımhane'de seçilen kütüphane kaleminin 3D modeli CNC Kurulum kütüphanesindeki sahneyle çizilir. Zorlanan sahne ayrı
// tarayıcıda koşar (cnc-kurulum-yeni-3b.spec.ts'deki neden); CI'ın yazılım çizicisinde 3D testte zorlanır (sahne/gl.ts).
test.use({ hesap: 'ornek.yonetici' });
test.use({ launchOptions: async ({ launchOptions }, kullan) => { await kullan({ ...launchOptions, args: [...(launchOptions.args ?? []), '--tmiv2-sahne-3b'] }); } });

test('örnek kalemin 3D modeli çizilir', async ({ page, ac, ag }) => {
  test.setTimeout(120_000);
  const genislik = page.viewportSize()?.width ?? 0;
  const klasor = process.env['TMIV2_EKRAN_GORUNTU_KLASORU'];
  await page.addInitScript(() => {
    (globalThis as { tmiv2Sahne3B?: string }).tmiv2Sahne3B = 'zorla';
    localStorage.setItem('tmiv2.cnc-kurulum.cizim-modu', '3d');
  });
  await ac('/takimhane');
  await page.getByRole('group', { name: 'Görünüm' }).filter({ visible: true }).first().getByRole('button', { name: 'Tümü', exact: true }).click();
  await page.getByLabel('Kalem ara').filter({ visible: true }).first().fill('Parmak Freze Ø16');
  await page.getByRole('row').filter({ hasText: 'Parmak Freze Ø16' }).or(page.locator('li').filter({ hasText: 'Parmak Freze Ø16' }))
    .filter({ visible: true }).first().getByText('Parmak Freze Ø16').first().click();
  // 4090: masaüstünde ayrıntı sağda yerinde, daha darda yan pencerede.
  const p = genislik >= 1024 ? page.getByRole('complementary', { name: 'Takım ayrıntısı' }) : page.getByRole('dialog');
  await expect(p.getByRole('button', { name: '3D' })).toHaveAttribute('aria-pressed', 'true');
  // Sahne yalnız görünür alanda çizer (cnc-kurulum sahne/Sahne.tsx): masaüstünde ayrıntı sayfanın sağında ilk ekranın altında kalabilir.
  await p.getByText('sürükle: döndür').scrollIntoViewIfNeeded();
  const tuval = p.locator('[data-cizim="3d"] .tc-cy-sahne-tuval');
  await expect(tuval).toBeVisible({ timeout: 60_000 });
  // Tuval görüntüyü 'bitmaprenderer' ile alır: width/height öznitelikleri 300x150'de kalır, görüntü öğenin boyundadır. Kopya öğenin
  // boyunda alınır; yoksa yalnız sol üst köşe okunur ve geniş pencerede ortadaki model kaçar (4149).
  await expect.poll(async () => tuval.evaluate((t: HTMLCanvasElement) => {
    const r = t.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return 0;
    const k = document.createElement('canvas'); k.width = Math.round(r.width); k.height = Math.round(r.height);
    const x = k.getContext('2d');
    if (x === null) return 0;
    x.drawImage(t, 0, 0, k.width, k.height);
    const d = x.getImageData(0, 0, k.width, k.height).data;
    let dolu = 0;
    for (let i = 3; i < d.length; i += 4 * 97) if ((d[i] ?? 0) > 0) dolu++;
    return dolu;
  }), { timeout: 60_000 }).toBeGreaterThan(0);
  if (klasor) await page.screenshot({ path: `${klasor}/7-ornek-3d-${String(genislik)}.png` });
  // 2B'ye dönünce çizim sahnesiz gelir.
  await p.getByRole('button', { name: '2B' }).click();
  await expect(p.locator('[data-cizim="2b"] svg')).toBeVisible();
  expect(ag.hatalar).toEqual([]);
});

// 4073 (karar a): referans kütüphanesinde 3D seçilince aynı sahne kurulur; 2B'ye dönüş sahnesizdir.
test('referans kütüphanesinde 3D model çizilir', async ({ page, ac, ag }) => {
  test.setTimeout(120_000);
  const genislik = page.viewportSize()?.width ?? 0;
  const klasor = process.env['TMIV2_EKRAN_GORUNTU_KLASORU'];
  await page.addInitScript(() => {
    (globalThis as { tmiv2Sahne3B?: string }).tmiv2Sahne3B = 'zorla';
    localStorage.setItem('tmiv2.cnc-kurulum.cizim-modu', '3d');
  });
  await ac('/takimhane/kutuphane');
  await page.getByRole('textbox', { name: 'Ara', exact: true }).fill('Parmak freze HSS-Co Ø12');
  const ad = page.getByText('Parmak freze HSS-Co Ø12', { exact: true }).filter({ visible: true }).first();
  await ad.click();
  const yer = genislik >= 1024 ? page.getByRole('complementary', { name: 'Takım ayrıntısı' }) : page.getByRole('dialog');
  const tuval = yer.locator('[data-cizim="3d"] .tc-cy-sahne-tuval');
  await expect(tuval).toBeVisible({ timeout: 60_000 });
  if (klasor) await page.screenshot({ path: `${klasor}/11-referans-3d-${String(genislik)}.png` });
  await yer.getByRole('button', { name: '2B' }).click();
  await expect(yer.locator('[data-cizim="2b"] svg')).toBeVisible();
  expect(ag.hatalar).toEqual([]);
});
