import type { Locator, Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { ADRES, expect, tasmaOlc, test } from './ortak.ts';

// 5358: Rota tablosu gerçek uçlarla. Excel'den kopyalanan liste yapıştırılır, sayfa yenilenince sunucudaki rota aynıdır.
test.use({ hesap: 'ornek.yonetici' });

const kutu = async (l: Locator) => { const k = await l.boundingBox(); if (!k) throw new Error('kutu yok'); return k; };
const tablosu = (page: Page) => page.getByRole('grid', { name: 'Rota tablosu' });
async function tabloyuAc(page: Page): Promise<Locator> {
  const sema = page.getByRole('region', { name: 'Ürün ve rotalar' });
  await expect(sema.locator('[data-parca="R1"]')).toBeVisible({ timeout: 30_000 });
  await sema.getByRole('group', { name: 'Görünüm' }).getByRole('button', { name: 'Tablo', exact: true }).click();
  await expect(tablosu(page)).toBeVisible();
  return tablosu(page);
}
async function hucre(t: Locator, satir: number, sutun: string): Promise<Locator> {
  const c = await t.locator('thead th[data-c]').filter({ has: t.page().getByText(sutun, { exact: true }) }).getAttribute('data-c');
  return t.locator(`td[data-r="${String(satir)}"][data-c="${c ?? ''}"]`);
}
const yapistir = (t: Locator, metin: string) => t.evaluate((e, m) => {
  const d = new DataTransfer();
  d.setData('text/plain', m);
  e.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }));
}, metin);

test('T18: Excel listesi yapıştırılır, yenileyince sunucudaki rota aynıdır', async ({ page, ac }) => {
  const genislik = page.viewportSize()?.width ?? 0;
  test.skip(genislik < 768, 'telefonda tablo bakmak ve küçük düzeltme içindir');
  test.setTimeout(90_000);
  // Örnek verideki rotasız iki kart: iki ölçü aynı veritabanında birlikte koşar, her biri kendi kartına taslak açar ve sonunda siler.
  const d = await (await page.request.get(`${ADRES}/api/plan/planlama-kaynagi`)).json() as { items: { id: string; code: string; type: string; aktif: boolean }[]; routeRevs: { itemId: string }[] };
  const bos = d.items.filter((x) => x.aktif && (x.type === 'mamul' || x.type === 'yari') && !d.routeRevs.some((r) => r.itemId === x.id));
  const urun = bos[genislik >= 1280 ? 0 : 1];
  if (urun === undefined) { test.skip(true, 'örnek veride rotasız kart yok'); return; }
  const gonder = async (yol: string, govde: unknown) => {
    const c = await page.request.post(`${ADRES}/api${yol}`, { headers: { 'istek-kimligi': randomUUID() }, data: govde });
    expect(c.status(), `${yol}: ${await c.text()}`).toBe(200);
    return await c.json() as { id: number; surum: number };
  };
  const taslak = await gonder(`/rota/urunler/${urun.id}/taslak-ac`, { kaynak: { tur: 'bos' } });
  const adimlari = async () => {
    const v = await (await page.request.get(`${ADRES}/api/plan/planlama-kaynagi`)).json() as { routeRevs: { id: string; surum: number; data: { steps: { name: string; setup: number | null; proc: number | null; terminGun: number | null }[] } }[] };
    const r = v.routeRevs.find((x) => x.id === String(taslak.id))!;
    return { surum: r.surum, l: r.data.steps.map((x) => [x.name, x.setup, x.proc, x.terminGun]) };
  };
  try {
    await ac(`/recete-rota/schema?urun=${urun.id}`);
    let t = await tabloyuAc(page);
    await (await hucre(t, 1, 'Operasyon')).click();
    await yapistir(t, 'Operasyon\tHazırlık dk\tİşlem dk\r\nTRN\t30\t5\r\nFRZ\t45\t12,5\r\nTRN\t10\t2,75\r\n');
    await expect.poll(async () => (await adimlari()).l.map((x) => x.slice(1)), { timeout: 15_000 }).toEqual([[30, 5, null], [45, 12.5, null], [10, 2.75, null]]);
    // Klavyeyle: hücreye yazılır, Enter alta iner.
    await (await hucre(t, 1, 'İşlem dk')).click();
    await page.keyboard.type('6');
    await page.keyboard.press('Enter');
    await page.keyboard.type('13,5');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await adimlari()).l.map((x) => x[2]), { timeout: 15_000 }).toEqual([6, 13.5, 2.75]);
    await page.reload();
    t = await tabloyuAc(page);
    await expect(await hucre(t, 2, 'İşlem dk')).toHaveText('13,5');
    expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
    // Pano: seçilen alan sekmeyle ayrılmış metin olarak kopyalanır.
    await (await hucre(t, 1, 'Hazırlık dk')).click();
    await (await hucre(t, 2, 'İşlem dk')).click({ modifiers: ['Shift'] });
    const kopya = await t.evaluate((e) => { const v = new DataTransfer(); e.dispatchEvent(new ClipboardEvent('copy', { clipboardData: v, bubbles: true, cancelable: true })); return v.getData('text/plain'); });
    expect(kopya.trim().split(/\r?\n/)).toEqual(['30\t6', '45\t13,5']);
  } finally {
    await gonder(`/rota/revizyonlar/${String(taslak.id)}/iptal`, { surum: (await adimlari()).surum });
  }
});

test('tablo her genişlikte sığar; sabit sütunda uzun ad hücrede kalır, büyütünce ekran tablonundur', async ({ page, ac }) => {
  await page.route(/\/api\/rota\/(urunler|revizyonlar)\//, (y) => (y.request().method() === 'POST' ? undefined : y.continue()));
  await ac('/recete-rota/schema');
  const genislik = page.viewportSize()?.width ?? 0;
  const t = await tabloyuAc(page);
  const ilk = await hucre(t, 1, 'Operasyon');
  await ilk.click();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  for (const r of [1, 2]) {
    const h = await hucre(t, r, 'Operasyon');
    await h.click();
    const [dis, ic] = [await kutu(h), await kutu(h.locator('.tc-ht-ic'))];
    expect(ic.x + ic.width).toBeLessThanOrEqual(dis.x + dis.width + 1);
  }
  if (genislik >= 1280) {
    // Giriş takımı 1280'de yana kaydırmadan sığar.
    expect(await t.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
  }
  await page.getByRole('button', { name: 'Büyüt', exact: true }).click();
  await expect(page.getByRole('toolbar', { name: 'Rota', exact: true })).toBeHidden();
  const boy = page.viewportSize()!.height;
  await expect.poll(async () => { const k = await kutu(t); return k.y; }).toBeLessThan(boy * 0.35);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('toolbar', { name: 'Rota', exact: true })).toBeVisible();
});

test('5465: tablonun yanındaki panelde girenin kodu ve adı okunur, miktar ve fire kesilmez', async ({ page, ac }) => {
  await page.route(/\/api\/rota\/(urunler|revizyonlar)\//, (y) => (y.request().method() === 'POST' ? undefined : y.continue()));
  // Tablet genişliğinde kısa kod geniş düzende de sığar; düzeni uzun kod ve ad ölçer.
  await page.route('**/api/plan/planlama-kaynagi', async (y) => {
    const c = await y.fetch();
    const d = await c.json() as { items: { type: string; code: string; name: string }[] };
    for (const x of d.items) if (x.type === 'ham') { x.code += '-ORNEK-UZUN-KOD-304L-10X1'; x.name += ' soğuk çekilmiş, uzun adlı örnek'; }
    await y.fulfill({ response: c, json: d });
  });
  await ac('/recete-rota/schema');
  const t = await tabloyuAc(page);
  await (await hucre(t, 1, 'Operasyon')).click();
  await page.getByRole('button', { name: 'Seçili adımın ayrıntısı' }).click();
  await page.getByRole('tab', { name: /^Malzeme/ }).click();
  const satir = page.locator('.tc-rr1-girenler > .tc-rr1-qtr:not(.tc-rr1-qtbas)').first();
  await expect(satir).toContainText('ORNEK-UZUN-KOD-304L-10X1');
  const kesilen = await satir.evaluate((e) => [...e.querySelectorAll<HTMLElement>('button, b, small, input')].filter((x) => x.scrollWidth > x.clientWidth + 1 && x.clientWidth > 0).map((x) => x.textContent || x.getAttribute('aria-label')));
  expect(kesilen).toEqual([]);
  const [ad, miktar] = [await kutu(satir.locator('.tc-rr1-qtn')), await kutu(satir.locator('.tc-rr1-alan-ic').first())];
  expect(ad.x + ad.width <= miktar.x + 1 || ad.y + ad.height <= miktar.y + 1).toBe(true);
});
