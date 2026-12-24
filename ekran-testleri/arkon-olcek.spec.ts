import type { Page } from '@playwright/test';
import { expect, test, YAZI_130 } from './ortak.ts';

const tabloda = (page: Page) => page.getByRole('region', { name: 'Üretim tablosu' }).getByRole('table', { name: 'Üretim' });

// 3944 (3934 b): Arkon ekranı ölçeklenmez; yazı tasarım değişkenlerinin boyutundadır.
test('Arkon ölçeklenmez: kök zoom 1, tablo yazısı tasarım boyutunda', async ({ page, ac }) => {
  await ac('/arkon/uretim?bolum=tablo');
  const tablo = tabloda(page);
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
  test(`Üretim telefonda: saat şeridi kesilmez, sekme adı görünür, belge taşmaz (yazı ${String(oran * 100)}%)`, async ({ page, ac }) => {
    test.skip((page.viewportSize()?.width ?? 0) >= 768, 'yalnız telefon genişliği');
    await ac('/arkon/uretim?bolum=tablo');
    await expect(tabloda(page)).toBeVisible({ timeout: 20_000 });
    if (oran !== 1) await page.addStyleTag({ content: YAZI_130 });
    // Rozet yerine sekme adı görünür, şeridin saati kesilmez (4487 D4).
    await expect.poll(() => page.locator('.tc-uh-merkez-saat').evaluate((e) => e.scrollWidth - e.clientWidth), { message: 'saat şeridi kesilmez' }).toBeLessThanOrEqual(0);
    await expect(page.getByRole('tab', { name: 'Tablo' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });
}

// 3959 (Arayüz 3944-1 bakışı): tema düğmesi saatle aynı satırda (4487 D4: Üretim'in ortak şeridinde).
test('Üretim ortak şeridi: tema düğmesi saatle aynı satır, tablette saat bloğu vardiya adıyla genişlemez', async ({ page, ac }) => {
  const en = page.viewportSize()?.width ?? 0;
  test.skip(en < 768, 'telefonda şerit sarar');
  await ac('/arkon/uretim?bolum=tablo');
  await expect(tabloda(page)).toBeVisible({ timeout: 20_000 });
  const bant = page.locator('.tc-uh-merkez-saat');
  // Örnek veri vardiya dışıdır ("—"); uzun vardiya adı Arayüz ölçümündeki gibi elle yazılır.
  await bant.locator('.tc-ay-saat small').evaluate((e) => { e.textContent = 'Vardiya Örnek Gündüz · 07:00-15:00'; });
  const tema = await bant.getByRole('button', { name: 'Tema değiştir' }).boundingBox();
  const saat = await bant.locator('.tc-ay-saat').boundingBox();
  expect(tema && saat && Math.abs((tema.y + tema.height / 2) - (saat.y + saat.height / 2)) < saat.height).toBe(true);
  // Arayüz 768 ölçümünde saat bloğu temayı alt satıra itiyordu.
  if (en < 1024) expect(saat?.width ?? 0).toBeLessThanOrEqual(140);
});

test('Hazırlık sütun düğmesindeki gizli sayısı okunur boyutta', async ({ page, ac }) => {
  await ac('/arkon/hazirlik');
  await expect(page.locator('.tc-ay2-takip-sutunlar > summary')).toBeVisible({ timeout: 20_000 });
  const ozet = page.locator('.tc-ay2-takip-sutunlar > summary small');
  test.skip(await ozet.count() === 0, 'gizli sütun yok');
  const px = await ozet.first().evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
  expect(px).toBeGreaterThanOrEqual(12);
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
  await page.addStyleTag({ content: YAZI_130 });
  const icerik = page.locator('.tc-kabuk-icerik');
  await expect.poll(() => icerik.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
  const k = await ozet.boundingBox();
  expect(k && k.x >= 0 && k.x + k.width <= 360).toBe(true);
});
