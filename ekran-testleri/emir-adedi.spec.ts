import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { ADRES, expect, tasmaOlc, test } from './ortak.ts';

// 4474: başlamamış emrin adedi. İşlemler > Adedi değiştir penceresi; sonuç (ihtiyaç) gelir, Kaydet ekranda ve tıklanır; kayıttan sonra
// emir sayfası yeni adedi, Kayıtlar "Emir adedi değişti" satırını gösterir. 360, 768 ve 1280 genişlikte yatay taşma yok.
// Test kendi Stoğa üretim emrini API'den açar (40 adet); örnek veriye başka yazmaz.
interface Rotalar { rotalar: { id: number; standart: boolean }[]; revizyonlar: { id: number; rotaId: number; durum: string }[] }
// saat-serbest: teslim yalnız ileride olsun diye bugünden sayılır; test sonucu tarihe bağlı değil.
const tarih = (gun: number): string => new Date(Date.now() + gun * 86_400_000).toISOString().slice(0, 10);

async function emirAc(page: Page): Promise<number> {
  const adaylar = (await (await page.request.get(`${ADRES}/api/siparisler/malzeme-secenekleri`)).json() as { satirlar: { no: number }[] }).satirlar;
  for (const { no } of adaylar) {
    const r = await (await page.request.get(`${ADRES}/api/rota/urunler/${String(no)}`)).json() as Rotalar;
    const standart = r.rotalar.find((x) => x.standart);
    const rev = r.revizyonlar.find((x) => x.rotaId === standart?.id && x.durum === 'yururlukte');
    if (rev === undefined) continue;
    const c = await page.request.post(`${ADRES}/api/rota/revizyonlar/${String(rev.id)}/emre-kopyala`, {
      headers: { 'istek-kimligi': randomUUID() }, data: { adet: 40, teslim: tarih(20), emirTuru: 'stok' },
    });
    expect(c.status(), await c.text()).toBe(200);
    return (await c.json() as { uretimEmriId: number }).uretimEmriId;
  }
  test.skip(true, 'örnek veride yürürlükte rotası olan satılabilir kart yok');
  return 0;
}

// Genişlik Playwright projesinden gelir (g360, g768, g1280).
test('adedi değiştir: pencere taşmaz, kayıt emir sayfasında ve kayıt defterinde görünür', async ({ page, ag, ac }) => {
  const id = await emirAc(page);
  await ac(`/uretim-emirleri/${String(id)}`);
  const ana = page.getByRole('main');
  await ana.getByRole('button', { name: /işlemleri$/ }).first().click();
  await page.getByRole('menuitem', { name: 'Adedi değiştir' }).click();
  const pencere = page.getByRole('dialog', { name: /adedini değiştir$/ });
  await expect(pencere.getByRole('group', { name: 'Bugünkü adet' })).toHaveText('40');
  await pencere.getByLabel(/^Yeni adet/).fill('25');
  await pencere.getByLabel(/^Neden/).fill('ORN deneme');
  await expect(pencere.getByRole('table', { name: 'Hammadde ihtiyacı' }).or(pencere.getByText('Malzeme ihtiyacı yok.'))).toBeVisible();
  const kaydet = pencere.getByRole('button', { name: 'Kaydet' });
  await expect(kaydet).toBeEnabled();
  await kaydet.scrollIntoViewIfNeeded();
  await expect(kaydet).toBeInViewport();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  expect(await pencere.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
  ag.sifirla();
  await kaydet.click();
  await expect.poll(() => ag.yazmalar).toContain(`POST /api/adimli-emirler/${String(id)}/adet`);
  await expect(pencere).toHaveCount(0);

  await ac(`/uretim-emirleri/${String(id)}?sekme=kayitlar`);
  await expect(ana.locator('.tc-emir-serit > div').filter({ hasText: 'Adet' }).locator('dd')).toHaveText('25');
  const defter = ana.getByRole('table', { name: 'Üretim kayıtları' });
  await expect(defter.getByText('Emir adedi değişti')).toBeVisible();
  await expect(defter.getByText('40 → 25')).toBeVisible();
  await expect(defter.getByText('ORN deneme')).toBeVisible();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
});
