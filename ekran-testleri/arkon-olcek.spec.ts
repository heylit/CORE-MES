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

// 4007, 4714: iş paketinin sayfası telefonda ve büyük yazıda yana taşmaz; Üretim tablosu düğmesi tam görünür. Belge değil kabuğun kendi
// kaydıran içeriği ölçülür. Paket tarayıcıda uydurulur (sentetik).
const PAKET = {
  id: 'ornek-olcek-1', no: 'ORN-UE-0701', opType: 'cnc', st: {}, partNo: 'ORN-P', part: 'ORN-Uzun parça adı örneği', rev: 'A', op: 'Op 10 · Torna', machine: '',
  target: 10, cycle: 30, due: '2026-11-27', priority: 'normal', material: '', note: '', files: [], primary: null, plan: [], steps: [{ id: 's1', t: 'Bağla', d: '', r: true }],
  status: 'draft', version: 0, dirty: true, createdAt: 1, updatedAt: 2, by: 'Ekran',
};
for (const [ad, genislik, buyukYazi] of [['277 px (360 ve %130 yazı)', 277, false], ['360 px büyük yazı', 360, true]] as const) {
  test(`İş paketi ${ad}: içerik yatay taşmaz, Üretim tablosu düğmesi tam görünür`, async ({ page, ac }) => {
    test.skip((page.viewportSize()?.width ?? 0) >= 768, 'yalnız telefon genişliği');
    await page.setViewportSize({ width: genislik, height: 780 });
    await page.route(/\/api\/arkon\/belgeler\/pkgs(\?.*)?$/, (r) => r.fulfill({ json: { belgeler: [{ kimlik: PAKET.id, surum: 1, govde: PAKET }] } }));
    await page.route('**/api/arkon/belgeler/pkgs/*/yaz', (r) => r.fulfill({ json: { sonuc: 'yazildi', surum: 2 } }));
    await ac(`/arkon/hazirlik/${PAKET.id}`);
    await expect(page.getByRole('heading', { level: 1, name: /ORN-UE-0701/ })).toBeVisible({ timeout: 20_000 });
    if (buyukYazi) await page.addStyleTag({ content: YAZI_130 });
    const icerik = page.locator('.tc-kabuk-icerik');
    await expect.poll(() => icerik.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
    const k = await page.getByRole('button', { name: 'Üretim tablosu' }).boundingBox();
    expect(k && k.x >= 0 && k.x + k.width <= genislik).toBe(true);
  });
}
