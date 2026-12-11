import type { Page, Route } from '@playwright/test';
import { expect, tasmaOlc, test } from './ortak.ts';

// Kart 4395: Kokpit Tezgâhlar'ın Tablo · Kanban ve Tablo · Gantt modu. Her tezgâh ortak tablonun satırı, son sütun işlerin kart şeridi. 1280'de bütün
// sütunlar yan yana; tablo alanı 900 px altında (768) Şu an ve İş ilk hücreye iner; telefonda (360) her satır kayıt kartı, şerit kartın
// içinde yana kayar. Hiçbir genişlikte sayfa yatay taşmaz. Çalışma ağ katmanında uydurmadır (page.route, ORN- veri); veritabanına yazılmaz.
test.use({ hesap: 'ornek.yonetici' });

const OPS = {
  'S1.a1': { job: 'S1', m: 'M1', S: 12, C: 18 }, 'S2.a1': { job: 'S2', m: 'M2', S: 20, C: 26 }, 'S3.a1': { job: 'S3', m: 'M1', S: 30, C: 36 },
};
const calisma = () => ({
  surum: 2, dataVer: 3, w: { dondurma: 4 }, locks: {}, down: [], ekMesai: [], kapali: [], kisitSurum: 2,
  D: {
    meta: { baslangic: '2026-10-19' },
    siparisler: ['S1', 'S2', 'S3'].map((id) => ({ id, urun: 'U1', adet: 6, termin: '2026-10-23 17:00' })),
    urunler: [{ id: 'U1', ad: 'ORN-Deneme burc', rota: [{ k: 'a1', ad: 'Torna', tezgahlar: [{ id: 'M1', cevrim: 60 }, { id: 'M2', cevrim: 60 }, { id: 'M3', cevrim: 60 }] }] }],
    tezgahlar: [{ id: 'M1', kod: 'ORN-T1', ad: 'Deneme torna 1' }, { id: 'M2', kod: 'ORN-T2', ad: 'Deneme torna 2' }, { id: 'M3', kod: 'ORN-T3', ad: 'Deneme torna 3' }],
    vardiyalar: [{ id: '1', bas: '00:00', bit: '23:59', molalar: [] }],
    calismaGunleri: { pzt: ['1'], sal: ['1'], car: ['1'], per: ['1'], cum: ['1'], cmt: ['1'], paz: [] },
  },
  plan: { dataVer: 3, ops: OPS, warn: [], ozet: { wT: 0, T: 0, late: 0 }, J: { S1: { C: 18, T: 0 }, S2: { C: 26, T: 0 }, S3: { C: 36, T: 0 } } },
});
const json = (r: Route, v: unknown) => r.fulfill({ json: v });
async function sunucu(page: Page) {
  await page.route('**/api/plan/planlama-calismasi/duzenleyen', (r) => json(r, { kisiId: null, kisi: null, zaman: null, surum: null }));
  await page.route('**/api/plan/planlama-calismasi/gonderme-onizlemesi', (r) => json(r, { kapali: [], kilitYetkisi: true, oneri: null, oneriNedeni: null, ihlaller: [] }));
  await page.route('**/api/plan/planlama-calismasi', (r) => json(r, { calisma: calisma(), surum: 1 }));
  await page.route('**/api/plan/taslagim', (r) => json(r, { taslak: null, calisma: calisma(), surum: 1 }));
}
async function karmaAc(page: Page, ac: (yol: string) => Promise<void>) {
  await page.clock.setSystemTime(new Date('2026-10-19T10:00:00+03:00'));
  await ac('/plan/kokpit');
  await expect(page.locator('.tc-pyq')).toBeVisible({ timeout: 20_000 });
  const karsilama = page.getByRole('button', { name: 'Başlayalım' });
  if (await karsilama.isVisible()) await karsilama.click();
  await page.locator('[data-ld-gorunum="tezgah"]').first().click();
  await page.locator('[data-ld-mod="karma"]').first().click();
  const bolum = page.getByRole('region', { name: 'Tezgâhlar: tablo ve kanban' });
  await expect(bolum).toBeVisible();
  return bolum;
}

test('Kokpit 4395: Tezgâhlar Tablo · Kanban açılır; satırlar ve kart şeridi; genişliğe göre düzen, taşma yok', async ({ page, ac, ag }, bilgi) => {
  await sunucu(page);
  const bolum = await karmaAc(page, ac);
  const seritT1 = bolum.getByRole('list', { name: 'ORN-T1 işleri' });
  await expect(seritT1.getByRole('listitem')).toHaveCount(2);
  await expect(bolum.getByRole('list', { name: 'ORN-T3 işleri' })).toContainText('İş yok');
  const en = page.viewportSize()?.width ?? 1280;
  const suAnBasligi = bolum.getByRole('columnheader', { name: 'Şu an' });
  if (en >= 1280) {
    // Bütün sütunlar yan yana; Şu an kendi sütununda.
    await expect(suAnBasligi).toBeVisible();
    await expect(bolum.locator('.tc-pyq-km-dar').first()).toBeHidden();
  } else if (en >= 768) {
    // Tablet: Şu an ve İş ilk hücrede.
    await expect(suAnBasligi).toBeHidden();
    await expect(bolum.locator('.tc-pyq-km-dar').first()).toBeVisible();
    await expect(bolum.locator('.tc-pyq-km-dar').first()).toContainText('iş');
  } else {
    // Telefon: kayıt kartı; şerit kartın içinde, kendi içinde yana kayar.
    await expect(bolum.locator('.tc-tablo-kap[data-kip="kart"]')).toHaveCount(1);
    await expect(seritT1).toBeVisible();
    expect(await seritT1.evaluate((el) => getComputedStyle(el).overflowX)).toBe('auto');
  }
  await seritT1.getByRole('listitem').first().scrollIntoViewIfNeeded();
  await expect(seritT1.getByRole('listitem').first()).toBeInViewport();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `/tmp/tmiv2-ekran/4395-karma-${bilgi.project.name}.png` });
  expect(ag.hatalar).toEqual([]);
});

// Tablo · Gantt: Şu an ve İş her genişlikte ilk hücrede (zaman şeridi geniş kalsın); telefonda şerit kart eninden geniş çizilir ve yana
// kayar, çubuk en az dokunma payı (44 px) kadardır. Aralık düğmeleri ve ‹ Bugün › ekrandadır; sayfa taşmaz.
test('Kokpit 4395: Tezgâhlar Tablo · Gantt zaman şeridi; çubuklar, aralık düğmeleri, telefonda yana kayar; taşma yok', async ({ page, ac, ag }, bilgi) => {
  await sunucu(page);
  await karmaAc(page, ac);
  await page.locator('[data-ld-mod="zaman"]').first().click();
  const bolum = page.getByRole('region', { name: 'Tezgâhlar: tablo ve Gantt' });
  await expect(bolum).toBeVisible();
  await expect(bolum.getByRole('group', { name: 'Zaman aralığı' }).getByRole('button', { name: '3 gün' })).toHaveAttribute('aria-pressed', 'true');
  await expect(bolum.getByRole('button', { name: 'Bugün' })).toBeVisible();
  const seritT1 = bolum.getByRole('list', { name: 'ORN-T1 zaman çizelgesi' });
  await expect(seritT1.getByRole('listitem')).toHaveCount(2);
  await expect(bolum.getByRole('columnheader', { name: 'Şu an' })).toBeHidden();
  const en = page.viewportSize()?.width ?? 1280;
  const cubuk = seritT1.getByRole('listitem').first();
  if (en < 768) {
    const kap = seritT1.locator('xpath=..');
    expect(await kap.evaluate((el) => getComputedStyle(el).overflowX)).toBe('auto');
    expect(await kap.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    expect((await cubuk.boundingBox())?.width ?? 0).toBeGreaterThanOrEqual(44);
  } else {
    await expect(bolum.locator('.tc-pyq-km-dar').first()).toBeVisible();
  }
  await cubuk.scrollIntoViewIfNeeded();
  await expect(cubuk).toBeInViewport();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await bolum.getByRole('group', { name: 'Zaman aralığı' }).getByRole('button', { name: 'Hafta' }).click();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `/tmp/tmiv2-ekran/4395-zaman-${bilgi.project.name}.png` });
  expect(ag.hatalar).toEqual([]);
});

// Siparişler: her emir bir satır; Tablo · Kanban'da adımlar kart, Tablo · Gantt'ta çubuk. Tablette ve Tablo · Gantt'ta Durum ve Adet ilk
// hücrede. Taşma yok.
test('Kokpit 4395: Siparişler Tablo · Kanban ve Tablo · Gantt emir satırlarıyla açılır; taşma yok', async ({ page, ac, ag }, bilgi) => {
  await sunucu(page);
  await page.clock.setSystemTime(new Date('2026-10-19T10:00:00+03:00'));
  await ac('/plan/kokpit');
  await expect(page.locator('.tc-pyq')).toBeVisible({ timeout: 20_000 });
  const karsilama = page.getByRole('button', { name: 'Başlayalım' });
  if (await karsilama.isVisible()) await karsilama.click();
  await page.locator('[data-ld-gorunum="siparis"]').first().click();
  await page.locator('[data-ld-mod="karma"]').first().click();
  const kanban = page.getByRole('region', { name: 'Siparişler: tablo ve kanban' });
  await expect(kanban.getByRole('list', { name: /işleri$/ })).toHaveCount(3);
  await expect(kanban.getByRole('list', { name: /işleri$/ }).first().getByRole('listitem')).toHaveCount(1);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  const en = page.viewportSize()?.width ?? 1280;
  if (en >= 768 && en < 1280) await expect(kanban.getByRole('columnheader', { name: 'Durum' })).toBeHidden();
  await page.screenshot({ path: `/tmp/tmiv2-ekran/4395-siparis-kanban-${bilgi.project.name}.png` });
  await page.locator('[data-ld-mod="zaman"]').first().click();
  const zaman = page.getByRole('region', { name: 'Siparişler: tablo ve Gantt' });
  await expect(zaman.getByRole('list', { name: /zaman çizelgesi$/ })).toHaveCount(3);
  if (en >= 768) await expect(zaman.getByRole('columnheader', { name: 'Durum' })).toBeHidden();
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `/tmp/tmiv2-ekran/4395-siparis-zaman-${bilgi.project.name}.png` });
  expect(ag.hatalar).toEqual([]);
});
