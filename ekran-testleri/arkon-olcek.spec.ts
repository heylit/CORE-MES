import { expect, test } from './ortak.ts';

// 3944 (3934 b): Arkon ekranı ölçeklenmez; yazı tasarım değişkenlerinin boyutundadır.
// 3935 a: telefonda pano özet kutuları tek şeritte yana kayar, tablo ilk ekrana yaklaşır; bant rozeti kesilmez.
test('Arkon ölçeklenmez: kök zoom 1, tablo yazısı tasarım boyutunda', async ({ page, ac }) => {
  await ac('/arkon/pano');
  const tablo = page.getByRole('table', { name: 'İstasyonlar' });
  await expect(tablo).toBeVisible({ timeout: 20_000 });
  const kok = await page.locator('.tc-ay').first().evaluate((e) => ({
    zoom: getComputedStyle(e).zoom,
    olcek: getComputedStyle(e).getPropertyValue('--tc-ay-olcek').trim(),
  }));
  expect(kok).toEqual({ zoom: '1', olcek: '' });
  const yazi = await tablo.locator('td').first().evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
  expect(yazi).toBeGreaterThanOrEqual(12);
});

for (const oran of [1, 1.3]) {
  test(`Pano telefonda: özet tek şerit, rozet kesilmez (yazı ${String(oran * 100)}%)`, async ({ page, ac }) => {
    const en = page.viewportSize()?.width ?? 0;
    test.skip(en >= 768, 'yalnız telefon genişliği');
    await ac('/arkon/pano');
    await expect(page.getByRole('table', { name: 'İstasyonlar' })).toBeVisible({ timeout: 20_000 });
    if (oran !== 1) {
      await page.evaluate((o) => {
        const k = document.documentElement.style;
        for (const [ad, px] of [['--yazi-xs', 12], ['--yazi-s', 14], ['--yazi-m', 16], ['--yazi-l', 18]] as const) k.setProperty(ad, `${String(px * o)}px`);
      }, oran);
    }
    const serit = page.getByRole('group', { name: 'Vardiya özeti' });
    const ustler = await serit.evaluate((e) => [...e.children].map((c) => Math.round(c.getBoundingClientRect().top)));
    expect(ustler.length).toBeGreaterThan(1);
    expect(new Set(ustler).size, 'özet kutuları tek satır').toBe(1);
    const kayar = await serit.evaluate((e) => getComputedStyle(e).overflowX);
    expect(kayar).toBe('auto');
    const rozet = await page.locator('.tc-ay-bant .tc-ay-rozet').evaluate((e) => e.scrollWidth - e.clientWidth);
    expect(rozet, 'rozet kesilmez').toBeLessThanOrEqual(0);
    await expect(page.locator('.tc-ay-bant').getByRole('heading', { name: 'Fabrika panosu' })).toBeVisible();
    // Belge yatay taşmaz.
    const tasma = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(tasma).toBeLessThanOrEqual(0);
  });
}

// 3959 (Arayüz 3944-1 bakışı): özet başlığı kesilmez, tablette 3+3; bantta tema düğmesi saatle aynı satırda.
test('Pano özet başlığı kesilmez; 768-1279 arası kutular 3+3; tema düğmesi saatle aynı satır', async ({ page, ac }) => {
  const en = page.viewportSize()?.width ?? 0;
  await ac('/arkon/pano');
  await expect(page.getByRole('table', { name: 'İstasyonlar' })).toBeVisible({ timeout: 20_000 });
  const serit = page.getByRole('group', { name: 'Vardiya özeti' });
  const kesik = await serit.locator('.tc-ay3-ozet-ust').evaluateAll((es) => es.filter((e) => e.scrollWidth > e.clientWidth).length);
  expect(kesik, 'kesik özet başlığı').toBe(0);
  if (en >= 768 && en < 1280) {
    const ustler = await serit.evaluate((e) => [...e.children].map((c) => Math.round(c.getBoundingClientRect().top)));
    const satir = new Map<number, number>();
    for (const u of ustler) satir.set(u, (satir.get(u) ?? 0) + 1);
    expect([...satir.values()], 'satır başına kutu').toEqual([3, 3]);
  }
  if (en >= 768) {
    const bant = page.locator('.tc-ay-bant');
    // Örnek veri vardiya dışıdır ("—"); uzun vardiya adı Arayüz ölçümündeki gibi elle yazılır.
    await bant.locator('.tc-ay-saat small').evaluate((e) => { e.textContent = 'Vardiya Örnek Gündüz · 07:00-15:00'; });
    const tema = await bant.getByRole('button', { name: 'Tema değiştir' }).boundingBox();
    const saat = await bant.locator('.tc-ay-saat').boundingBox();
    expect(tema && saat && Math.abs((tema.y + tema.height / 2) - (saat.y + saat.height / 2)) < saat.height).toBe(true);
    // Tablette saat bloğu vardiya adıyla genişlemez (Arayüz 768 ölçümünde temayı alt satıra itiyordu).
    if (en < 1024) expect(saat?.width ?? 0).toBeLessThanOrEqual(140);
  }
});

test('Hazırlık sütun düğmesindeki gizli sayısı okunur boyutta', async ({ page, ac }) => {
  await ac('/arkon/hazirlik');
  await expect(page.locator('.tc-ay2-takip-sutunlar > summary')).toBeVisible({ timeout: 20_000 });
  const ozet = page.locator('.tc-ay2-takip-sutunlar > summary small');
  test.skip(await ozet.count() === 0, 'gizli sütun yok');
  const px = await ozet.first().evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
  expect(px).toBeGreaterThanOrEqual(12);
});

test('Kalite notundaki Kalite Merkezi bağlantısı dokunmatik genişlikte 44 px', async ({ page, ac }) => {
  const en = page.viewportSize()?.width ?? 0;
  test.skip(en >= 1024, 'yalnız dokunmatik genişlik');
  await ac('/arkon/kalite');
  const bag = page.getByRole('link', { name: "Kalite Merkezi'ni aç" });
  await expect(bag).toBeVisible({ timeout: 20_000 });
  const boy = (await bag.boundingBox())?.height ?? 0;
  expect(boy).toBeGreaterThanOrEqual(44);
});

// 3962 (Arayüz 3962-1 notu): uzun sütun seçicisi açılınca görünür alana kaydırılır; alt kenarı ekranın içinde kalır.
test('Hazırlık sütun seçicisi açılınca tamamı görünür', async ({ page, ac }) => {
  await ac('/arkon/hazirlik');
  const ozet = page.locator('.tc-ay2-takip-sutunlar > summary');
  await expect(ozet).toBeVisible({ timeout: 20_000 });
  await ozet.click();
  const secici = page.locator('.tc-ay2-takip-sutunlar > fieldset');
  await expect(secici).toBeVisible();
  await expect.poll(async () => {
    const k = await secici.boundingBox();
    const alt = await page.evaluate(() => {
      const c = document.querySelector('.tc-kabuk-alt');
      const r = c?.getBoundingClientRect();
      return r && r.height > 0 && r.top > 0 ? r.top : window.innerHeight;
    });
    return k ? Math.round(k.y + k.height - alt) : 999;
  }).toBeLessThanOrEqual(1);
});

// 4007: 360 px ve %130 yazı (277 px CSS genişliği) Hazırlık içeriği yana taşmaz. Belge değil kabuğun kendi kaydıran içeriği ölçülür.
test('Hazırlık 277 px (360 ve %130 yazı) içerik yatay taşmaz', async ({ page, ac }) => {
  test.skip((page.viewportSize()?.width ?? 0) >= 768, 'yalnız telefon genişliği');
  await page.setViewportSize({ width: 277, height: 780 });
  await ac('/arkon/hazirlik');
  await expect(page.locator('.tc-ay2-takip-sutunlar > summary')).toBeVisible({ timeout: 20_000 });
  const icerik = page.locator('.tc-kabuk-icerik');
  await expect.poll(() => icerik.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
  // Sütunlar düğmesi araç satırında tam görünür (sola taşıp kesilmez).
  const k = await page.locator('.tc-ay2-takip-sutunlar > summary').boundingBox();
  expect(k && k.x >= 0).toBe(true);
});

// 4007 (Arayüz 4007-1 notu): 360 px ve büyük yazıda (tasarım değişkenleri x1,3) araç satırı alta sarar; Sütunlar düğmesi sola taşıp kesilmez.
test('Hazırlık 360 px büyük yazıda Sütunlar düğmesi tam görünür', async ({ page, ac }) => {
  test.skip((page.viewportSize()?.width ?? 0) >= 768, 'yalnız telefon genişliği');
  await page.setViewportSize({ width: 360, height: 780 });
  await ac('/arkon/hazirlik');
  const ozet = page.locator('.tc-ay2-takip-sutunlar > summary');
  await expect(ozet).toBeVisible({ timeout: 20_000 });
  await page.evaluate(() => {
    const k = document.documentElement.style;
    for (const [ad, px] of [['--yazi-xs', 12], ['--yazi-s', 14], ['--yazi-m', 16], ['--yazi-l', 18]] as const) k.setProperty(ad, `${String(px * 1.3)}px`);
  });
  const icerik = page.locator('.tc-kabuk-icerik');
  await expect.poll(() => icerik.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
  const k = await ozet.boundingBox();
  expect(k && k.x >= 0 && k.x + k.width <= 360).toBe(true);
});
