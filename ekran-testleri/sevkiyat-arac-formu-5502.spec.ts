import { randomUUID } from 'node:crypto';
import { ADRES, expect, kutusundanTasanlar, tasmaOlc, test, yazi130 } from './ortak.ts';

// 5502: araç penceresi ortak özetli formda. Kayıt gerçek sunucuya yazılır, sonunda pasifleştirilir.
test.use({ hesap: 'ornek.yonetici' });

test('Yeni araç: eksikler alanında yazar, iki basış tek araç açar, kayıtlı ağırlık değişmeden döner', async ({ page, ac }) => {
  if (page.viewportSize()!.width === 360) await yazi130(page);
  const ad = `ORN Araç ${randomUUID().slice(0, 6)}`, istek: Record<string, unknown>[] = []; let id: number | null = null;
  page.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith('/sevkiyat/araclar/ekle')) istek.push(r.postDataJSON() as Record<string, unknown>); });
  try {
    await ac('/sevkiyat/araclar?yeni=1');
    const p = page.getByRole('dialog', { name: 'Yeni araç' }), kaydet = p.locator('button[type=submit]');
    await kaydet.click();
    await expect(p.getByText('Aracın adını yazın.')).toBeVisible();
    await expect(p.getByLabel(/^Ad/)).toBeFocused();
    await expect(kaydet).toBeInViewport({ ratio: 1 });
    expect(await kutusundanTasanlar(page, '[role="dialog"] .tc-ozf-alanlar > *, [role="dialog"] button'), 'kutusundan taşan').toEqual([]);
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    await p.getByLabel(/^Ad/).fill(ad);
    await p.getByLabel(/^Kapasite \(palet/).fill('4');
    await p.getByLabel(/^Kapasite \(kg/).fill('1.500');
    await kaydet.click();
    await expect(p.getByText(/^Nokta belirsiz: 1500/)).toBeVisible();
    expect(istek).toEqual([]);
    await p.getByLabel(/^Kapasite \(kg/).fill('1500,5');
    const cevap = page.waitForResponse('**/sevkiyat/araclar/ekle');
    await kaydet.dblclick();
    id = (await (await cevap).json() as { arac: { id: number } }).arac.id;
    await expect(p).toHaveCount(0);
    expect(istek).toHaveLength(1);
    expect(istek[0]).toMatchObject({ ad, kapasiteKilogram: 1500.5, kapasitePalet: 4, kilometreMaliyeti: null });
    await page.getByRole('button', { name: `${ad} aracını düzenle` }).click();
    const d = page.getByRole('dialog', { name: 'Aracı düzenle' });
    await expect(d.getByLabel(/^Kapasite \(kg/)).toHaveValue('1500,5');
    await d.getByRole('button', { name: 'Vazgeç' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  } finally {
    if (id !== null) expect((await page.request.post(`${ADRES}/api/sevkiyat/araclar/${String(id)}/pasiflestir`, { data: {}, headers: { origin: ADRES, 'istek-kimligi': randomUUID() } })).status()).toBe(200);
  }
});
