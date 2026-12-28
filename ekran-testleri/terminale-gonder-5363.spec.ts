import { randomUUID } from 'node:crypto';
import type { Locator, Page } from '@playwright/test';
import { ADRES, expect, tasmaOlc, test } from './ortak.ts';

// 5363: hazırlık maddeleri kapalı türde iş tablodan gönderilir, geri çekilir ve toplu seçilir; Hazırlık listesi aynı şeyi söyler.
// Test kendi Stoğa üretim emrini açar ve gerçek uçla gönderir. Şablon ortaktır, başka test ona bakar: maddeler yalnız bu sayfanın
// okumasında kapatılır, işin terminaldeki yeri sunucudan geldiği gibi kalır. Veritabanı ortaktır: gönderilen her iş
// denemenin sonunda geri çekilir, yoksa o istasyonun terminalinde kalır.
interface Rotalar { rotalar: { id: number; standart: boolean }[]; revizyonlar: { id: number; rotaId: number; durum: string }[] }
interface Pano { isler: { isEmriId: number; emirId: number; emirNo: string; opNo: number; istasyonId: number | null }[] }
type Oku<T> = (yol: string) => Promise<T>;

async function emirAc(page: Page): Promise<{ emirNo: string; isler: Pano['isler'] }> {
  const oku = async <T>(yol: string): Promise<T> => await (await page.request.get(`${ADRES}/api${yol}`)).json() as T;
  const { satirlar } = await (oku as Oku<{ satirlar: { no: number }[] }>)('/siparisler/malzeme-secenekleri');
  for (const { no } of satirlar) {
    const r = await (oku as Oku<Rotalar>)(`/rota/urunler/${String(no)}`);
    const rev = r.revizyonlar.find((x) => x.rotaId === r.rotalar.find((y) => y.standart)?.id && x.durum === 'yururlukte');
    if (rev === undefined) continue;
    const c = await page.request.post(`${ADRES}/api/rota/revizyonlar/${String(rev.id)}/emre-kopyala`, { headers: { 'istek-kimligi': randomUUID() }, data: { adet: 12, teslim: null, emirTuru: 'stok' } });
    expect(c.status(), await c.text()).toBe(200);
    const { uretimEmriId } = await c.json() as { uretimEmriId: number };
    const isler = (await (oku as Oku<Pano>)('/arkon/uretim-panosu')).isler.filter((i) => i.emirId === uretimEmriId && i.istasyonId !== null);
    if (isler.length >= 2) return { emirNo: isler[0]!.emirNo, isler: isler.slice(0, 2) };
  }
  test.skip(true, 'örnek veride iki istasyonlu adımı olan yürürlükte rota yok');
  throw new Error('atlandı');
}

// Öteki sayfa ortak sarmalamanın (ortak.ts) dışında açılır; kapanan sokete giden okuma burada yeniden gönderilir.
async function maddeleriKapat(page: Page): Promise<void> {
  const kapali = <T extends { maddeler: object[] }>(k: T): T => ({ ...k, maddeler: k.maddeler.map((m) => ({ ...m, hal: 'gerekmez' })) });
  await page.route('**/api/arkon/uretim-panosu*', async (r) => {
    const c = await r.fetch({ maxRetries: 2 });
    const g = await c.json() as { hazirlik: { isler: { maddeler: object[] }[] } };
    await r.fulfill({ response: c, json: { ...g, hazirlik: { isler: g.hazirlik.isler.map((h) => ({ ...kapali(h), eksik: 0, uyari: 0, tamam: 0, gerekli: 0 })) } } });
  });
  await page.route('**/api/adimli-emirler/adim-matrisi*', async (r) => {
    const c = await r.fetch({ maxRetries: 2 });
    const g = await c.json() as { emirler: { adimlar: { maddeler: object[] }[] }[] };
    await r.fulfill({ response: c, json: { ...g, emirler: g.emirler.map((e) => ({ ...e, adimlar: e.adimlar.map(kapali) })) } });
  });
}

async function tabloAc(page: Page, ac: (yol: string) => Promise<void>, emirNo: string): Promise<Locator> {
  await ac('/arkon/uretim?bolum=tablo&satirlar=emir&sutunlar=hazirlik');
  const t = page.getByRole('region', { name: 'Üretim tablosu' }).getByRole('table', { name: 'Üretim' });
  await expect(t).toBeVisible({ timeout: 20_000 });
  // Telefonda işler kapalı gelir.
  const dal = t.locator('tbody tr').filter({ hasText: emirNo }).first().locator('td.tc-tablo-ac button[aria-expanded="false"]');
  if (await dal.count() > 0) await dal.click();
  return t;
}
const pencere = (page: Page) => page.getByRole('dialog', { name: /^Terminale gönder/ });
async function pencereyiOnayla(page: Page, gonder: RegExp): Promise<void> {
  const p = pencere(page);
  await expect(p).toBeVisible();
  // Eksikler ilk kutuyla kabul edilir ("Hepsini işaretle" ya da tek eksik); eksiği olmayan işte kutu yoktur.
  await expect(p.getByRole('button', { name: /gönder|Gönderilecek/i })).toBeVisible();
  if (await p.getByRole('checkbox').count() > 0) await p.getByRole('checkbox').first().check();
  await p.getByRole('button', { name: gonder }).click();
  await expect(p).toHaveCount(0, { timeout: 20_000 });
}

async function geriCek(page: Page, t: Locator, ad: string): Promise<void> {
  await t.getByRole('button', { name: `Geri çek: ${ad}` }).click();
  await page.getByRole('dialog', { name: /geri çek/i }).getByRole('button', { name: /geri çek/i }).last().click();
  await expect(t.getByRole('button', { name: `Gönder: ${ad}` })).toBeVisible({ timeout: 20_000 });
}

test('hazırlığı kapalı iş satırdan gönderilir ve geri çekilir; Hazırlık listesi aynı şeyi söyler', async ({ page, ac, ag }) => {
  const { emirNo, isler } = await emirAc(page);
  const ad = `${emirNo} OP ${String(isler[0]!.opNo)}`;
  await maddeleriKapat(page);
  const listede = async (soz: string) => {
    await ac(`/uretim-emirleri/hazirlik-listesi?ara=${emirNo}`);
    const kayit = page.locator('main').locator('tr, article').filter({ hasText: emirNo }).first();
    await expect(kayit).toContainText(soz);
    expect(await page.locator('main.tc-kabuk-icerik').evaluate((m) => m.scrollWidth - m.clientWidth), 'liste yana taşmaz').toBeLessThanOrEqual(0);
  };
  await listede('Terminale gönder');

  let t = await tabloAc(page, ac, emirNo);
  const satir = () => t.locator('tbody tr').filter({ has: page.getByRole('button', { name: new RegExp(`^(Gönder|Geri çek): ${ad}$`) }) });
  await expect(satir()).toContainText('Gönderilmedi');
  await expect(t).not.toContainText('0 / 0 madde');
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  await t.getByRole('button', { name: `Gönder: ${ad}` }).click();
  await pencereyiOnayla(page, /gönder/i);
  await expect(t.getByRole('button', { name: `Geri çek: ${ad}` })).toBeVisible({ timeout: 20_000 });
  await expect(satir()).toContainText('Terminalde');

  await listede('Başlamaya hazır');

  t = await tabloAc(page, ac, emirNo);
  await geriCek(page, t, ad);
  await listede('Terminale gönder');
  expect(ag.hatalar).toEqual([]);
});

test('"Toplu seç" menü açılmadan görünür; hazırlığı kapalı iki iş birlikte gönderilir ve geri çekilir', async ({ page, ac, ag }) => {
  const { emirNo, isler } = await emirAc(page);
  const adlar = isler.map((i) => `${emirNo} OP ${String(i.opNo)}`);
  await maddeleriKapat(page);
  const t = await tabloAc(page, ac, emirNo);
  const bolge = page.getByRole('region', { name: 'Üretim tablosu' });
  const topluSec = bolge.getByRole('button', { name: 'Toplu seç' });
  await expect(topluSec).toBeVisible();
  // Araç satırı telefonda da tek sıradır: düğme, yanındaki menü düğmesiyle aynı hizada durur.
  const menu = bolge.locator('summary[aria-label="Tablo seçenekleri"]');
  if (await menu.count() > 0) {
    const [d, m] = [(await topluSec.boundingBox())!, (await menu.boundingBox())!];
    expect(Math.abs(d.y + d.height / 2 - m.y - m.height / 2), 'aynı sıra').toBeLessThanOrEqual(4);
  }
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);

  const cubuk = page.getByRole('toolbar', { name: 'Seçilen işler' });
  const sec = async () => {
    await topluSec.click();
    for (const ad of adlar) await t.getByRole('checkbox', { name: `Seç: ${ad}`, exact: true }).check();
  };
  await sec();
  await cubuk.getByRole('button', { name: '2 işi gönder' }).click();
  await pencereyiOnayla(page, /^2 işi gönder$/);
  for (const ad of adlar) await expect(t.getByRole('button', { name: `Geri çek: ${ad}` })).toBeVisible({ timeout: 20_000 });

  if (await cubuk.count() > 0) await cubuk.getByRole('button', { name: 'Seçimi bitir' }).click();
  await sec();
  await cubuk.getByRole('button', { name: /^2 işi geri çek/ }).click();
  await page.getByRole('dialog', { name: /geri çek/i }).getByRole('button', { name: /geri çek/i }).last().click();
  for (const ad of adlar) await expect(t.getByRole('button', { name: `Gönder: ${ad}` })).toBeVisible({ timeout: 20_000 });
  expect(ag.hatalar).toEqual([]);
});

test('pencere açıkken başkası gönderirse iş ikinci kez gönderilmez, atlandığı söylenir', async ({ page, ac, context, ag }) => {
  const { emirNo, isler } = await emirAc(page);
  const ad = `${emirNo} OP ${String(isler[0]!.opNo)}`;
  await maddeleriKapat(page);
  const t = await tabloAc(page, ac, emirNo);
  await t.getByRole('button', { name: `Gönder: ${ad}` }).click();
  const p = pencere(page);
  await p.getByRole('checkbox').first().check();

  const oteki = await context.newPage();
  await maddeleriKapat(oteki);
  await oteki.goto(`${ADRES}/arkon/hazirlik?gonder=${String(isler[0]!.isEmriId)}`);
  // Pencere gönderme sürerken başka adla durur; öteki sayfa ancak paket yazılınca kapanır.
  await Promise.all([oteki.waitForResponse((c) => /\/pkgs\/.+\/yaz$/.test(c.url()) && c.ok()), pencereyiOnayla(oteki, /gönder/i)]);
  await oteki.close();

  ag.sifirla();
  await p.getByRole('button', { name: /gönder/i }).click();
  await expect(page.getByRole('status').filter({ hasText: '1 iş atlandı' })).toBeVisible();
  await expect(p).toHaveCount(0);
  expect(ag.yazmalar.filter((y) => y.includes('/pkgs/')), 'paket ikinci kez yazılmaz').toEqual([]);
  // Atlanan işten sonra ekran o işin paket sayfasındadır.
  await geriCek(page, await tabloAc(page, ac, emirNo), ad);
});

test('5374: gönderilmemiş iş iş panosunda ayrı bölümdedir ve açılmaz; gönderilince "Başlayabilir"e geçer', async ({ page, ac, ag }) => {
  const { emirNo, isler } = await emirAc(page);
  const ad = `${emirNo} OP ${String(isler[0]!.opNo)}`;
  await maddeleriKapat(page);
  const pano = page.getByRole('region', { name: 'İş panosu' });
  const panoda = async (bolum: string) => {
    await ac('/arkon/uretim?bolum=is-panosu');
    await pano.getByRole('button', { name: /^Tümü \d/ }).click();
    const b = pano.getByRole('region', { name: bolum, exact: true });
    const hepsi = b.getByRole('button', { name: /^Hepsini göster/ });
    await expect(b).toBeVisible();
    if (await hepsi.count() > 0) await hepsi.click();
    const kart = b.getByRole('article').filter({ hasText: emirNo });
    await expect(kart).toHaveCount(1);
    expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
    return kart;
  };
  await expect((await panoda('Terminale gönderilmedi')).getByRole('button', { name: /İşi aç/ })).toHaveCount(0);

  const t = await tabloAc(page, ac, emirNo);
  await t.getByRole('button', { name: `Gönder: ${ad}` }).click();
  await pencereyiOnayla(page, /gönder/i);
  await expect(t.getByRole('button', { name: `Geri çek: ${ad}` })).toBeVisible({ timeout: 20_000 });
  await panoda('Başlayabilir');
  await geriCek(page, await tabloAc(page, ac, emirNo), ad);
  expect(ag.hatalar).toEqual([]);
});
