import { randomUUID } from 'node:crypto';
import { expect, kutusundanTasanlar, tasmaOlc, test, yazi130 } from './ortak.ts';

// 5502: toplantı penceresi ortak özetli formda. Gerçek sunucuya yazar.
test.use({ hesap: 'ornek.yonetici' });

test('toplantı formu: eksikler alanında yazar, çakışma uyarısı Kaydet\'i örtmez, iki basış tek toplantı açar', async ({ page, ac }) => {
  if (page.viewportSize()!.width === 360) await yazi130(page);
  await page.route('**/api/toplantilar/cakismalar?*', (r) => r.fulfill({ json: { cakismalar: ['ORN-A', 'ORN-B', 'ORN-C'].map((ad) => ({ tur: 'kisi', ad, baslangic: '2027-02-01T06:00:00Z', bitis: '2027-02-01T07:00:00Z' })) } }));
  const baslik = `ORN toplantı ${randomUUID().slice(0, 6)}`, istek: Record<string, unknown>[] = [];
  page.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith('/api/toplantilar')) istek.push(r.postDataJSON() as Record<string, unknown>); });
  await ac('/toplantilar');
  await page.getByRole('button', { name: 'Toplantı ekle' }).click();
  const p = page.getByRole('dialog', { name: 'Yeni toplantı' }), kaydet = p.locator('button[type=submit]'), uyari = p.locator('.tc-top-cakisma');
  await kaydet.click();
  await expect(p.getByText('Başlık zorunlu.')).toBeVisible();
  await expect(p.getByLabel(/^Başlık/)).toBeFocused();
  await p.getByLabel(/^Başlık/).fill(baslik);
  await p.getByLabel(/^Tarih/).fill('2027-02-01');
  await p.getByLabel(/^Başlangıç/).fill('10:00');
  await expect(p.getByLabel(/^Bitiş/)).toHaveValue('10:30');
  // Uyarı yapışkandır: form başında da sonunda da görünür, düğmeye binmez.
  await expect(uyari).toBeInViewport({ ratio: 1 });
  await expect(kaydet).toBeInViewport({ ratio: 1 });
  const madde = p.getByLabel(/^Yeni madde/);
  await madde.fill('ORN ilk madde');
  await madde.press('Enter');
  await expect(p.getByText('ORN ilk madde')).toBeVisible();
  expect(istek).toEqual([]);
  // Odaktaki kutu yapışkan uyarının altında kalmaz.
  await madde.focus();
  const [m, u] = [await madde.boundingBox(), await uyari.boundingBox()];
  expect(m!.y + m!.height, 'kutu uyarının altında').toBeLessThanOrEqual(u!.y + 1);
  await madde.fill('ORN unutulan');
  await kaydet.click();
  await expect(p.getByText(/gündeme eklenmedi/)).toBeVisible();
  await expect(madde).toBeFocused();
  await p.getByRole('button', { name: 'Madde ekle' }).click();
  expect(await kutusundanTasanlar(page, '[role="dialog"] .tc-ozf-alanlar > *, [role="dialog"] button'), 'kutusundan taşan').toEqual([]);
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  await kaydet.dblclick();
  await expect(p).toHaveCount(0);
  await expect(page.getByText(baslik).first()).toBeVisible();
  expect(istek).toHaveLength(1);
  expect(istek[0]).toMatchObject({ baslik, gundem: ['ORN ilk madde', 'ORN unutulan'], konu: { tur: 'serbest' } });
});
