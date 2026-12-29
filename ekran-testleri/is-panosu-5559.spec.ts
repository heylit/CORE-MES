import { randomUUID } from 'node:crypto';
import type { Locator, Page } from '@playwright/test';
import { ADRES, expect, tasmaOlc, test } from './ortak.ts';

// 5559: iş panosu ile Sıra tek tahtada. Gerçek sunucuda: sıra düğmeyle ve sürükleyerek değişir, yeniden açınca ve öteki dizilişte aynıdır;
// sunucunun reddinde kart yerinde kalır. Örnek veride hiçbir istasyonun iki işi yoktur: test aynı rotadan iki emir açar.
test.use({ hesap: 'ornek.yonetici' });
// Her test kendi iki işini açar; bir istasyonun tek sırası olduğu için art arda koşarlar.
test.describe.configure({ mode: 'serial' });
const pano = (page: Page) => page.getByRole('region', { name: 'İş panosu' });
const sutunSec = (page: Page, ad: string) => pano(page).getByRole('group', { name: 'Sütunlar' }).getByRole('button', { name: ad }).click();
const sira = (s: Locator) => s.locator('.tc-ip-kart').evaluateAll((l) => l.map((e) => (e as HTMLElement).dataset['kayma'] ?? ''));
// Telefonda uzun sütunun ilk kartları çizilir; gerisi düğmeyle açılır.
async function hepsiniGoster(page: Page): Promise<void> {
  await expect(pano(page).locator('.tc-ip-kart').first()).toBeVisible();
  const d = pano(page).getByRole('button', { name: /^Hepsini göster/ });
  for (let n = await d.count(); n > 0; n -= 1) await d.first().click();
}

interface Rotalar { rotalar: { id: number; standart: boolean }[]; revizyonlar: { id: number; rotaId: number; durum: string }[] }
interface Is { isEmriId: number; emirId: number; istasyonId: number | null }
// Testin aynı istasyonda bekleyen iki işinin kart anahtarı, tahtadaki sırasıyla.
let acilan: [string, string] | undefined;
async function ikiIsAc(page: Page): Promise<[string, string]> {
  const oku = async <T>(yol: string): Promise<T> => await (await page.request.get(`${ADRES}/api${yol}`)).json() as T;
  const { satirlar } = await oku<{ satirlar: { no: number }[] }>('/siparisler/malzeme-secenekleri');
  for (const { no } of satirlar) {
    const r = await oku<Rotalar>(`/rota/urunler/${String(no)}`);
    const rev = r.revizyonlar.find((x) => x.rotaId === r.rotalar.find((y) => y.standart)?.id && x.durum === 'yururlukte');
    if (rev === undefined) continue;
    const ilkIs: Is[] = [];
    for (let n = 0; n < 2; n += 1) {
      const c = await page.request.post(`${ADRES}/api/rota/revizyonlar/${String(rev.id)}/emre-kopyala`, { headers: { 'istek-kimligi': randomUUID() }, data: { adet: 12, teslim: null, emirTuru: 'stok' } });
      expect(c.status(), await c.text()).toBe(200);
      const { uretimEmriId } = await c.json() as { uretimEmriId: number };
      const is = (await oku<{ isler: Is[] }>('/arkon/uretim-panosu')).isler.find((i) => i.emirId === uretimEmriId && i.istasyonId !== null);
      if (is === undefined) break;
      ilkIs.push(is);
    }
    if (ilkIs.length === 2 && ilkIs[0]!.istasyonId === ilkIs[1]!.istasyonId) return [`tmi-ie-${String(ilkIs[0]!.isEmriId)}`, `tmi-ie-${String(ilkIs[1]!.isEmriId)}`];
  }
  throw new Error('örnek veride istasyonlu adımı olan yürürlükte rota yok');
}

// Testin iki işinin durduğu sütun ve ilk işin ardındaki kart. Veritabanı ortaktır: başka test araya iş açabilir.
async function doluSutun(page: Page): Promise<{ s: Locator; ilk: string[]; a: string; b: string }> {
  const [bir, iki] = acilan!;
  await hepsiniGoster(page);
  const s = pano(page).locator('section[aria-label^="Sütun "]').filter({ has: page.locator(`[data-kayma="${bir}"]`) });
  await expect(s.locator(`[data-kayma="${iki}"]`)).toBeVisible();
  const ilk = await sira(s);
  const a = ilk.find((k) => k === bir || k === iki)!;
  return { s, ilk, a, b: ilk[ilk.indexOf(a) + 1]! };
}

// Sırayı yazan adım. Aynı anda koşan test istasyona iş açtıysa sunucu haklı olarak "Kuyruk değişti" der; adım yalnız o zaman, yeni
// açılan sayfada yinelenir. Liste değişmeden gelen ret hatadır.
async function sirala(page: Page, ag: { sifirla: () => void }, hazirla: () => Promise<{ s: Locator; yaz: () => Promise<void> }>): Promise<void> {
  let once: string[] | undefined;
  for (;;) {
    const { s, yaz } = await hazirla();
    const liste = await sira(s);
    if (once !== undefined) expect(liste, 'istasyona iş girmeden sıra reddedildi').not.toEqual(once);
    once = liste;
    const [c] = await Promise.all([page.waitForResponse(/\/arkon\/kuyruk-sira\/sirala$/), yaz()]);
    if (c.ok()) return;
    expect(await c.text()).toContain('Kuyruk değişti');
    ag.sifirla();
  }
}

// Bir istasyonun tek sırası vardır: üç genişlik aynı anda koşarsa birbirinin sırasını değiştirir. Tek projede art arda koşar.
const TEK_KOSU = 'üç genişlik g1280 projesinde art arda koşar';
const GENISLIKLER = [[1280, 800], [768, 1024], [360, 740]] as const;
for (const [genislik, yukseklik] of GENISLIKLER) {
  test(`${String(genislik)} genişlikte sıra ayrıntıdaki düğmeyle ve sürükleyerek değişir, yeniden açınca aynıdır`, async ({ page, ac, ag }, bilgi) => {
    test.skip(bilgi.project.name !== 'g1280', TEK_KOSU);
    await page.setViewportSize({ width: genislik, height: yukseklik });
    acilan = await ikiIsAc(page);
    let d!: Awaited<ReturnType<typeof doluSutun>>;
    const p = page.getByRole('dialog');
    await sirala(page, ag, async () => {
      await ac('/arkon/uretim?bolum=kuyruk');
      d = await doluSutun(page);
      await d.s.locator(`[data-kayma="${d.a}"] .tc-ip-kart-ac`).click();
      return { s: d.s, yaz: () => p.getByRole('button', { name: 'Aşağı' }).click() };
    });
    const { s, ilk, a, b } = d;
    // Bu arada başka testin açtığı iş karşılaştırmaya girmez; öteki kartların yeri değişmez.
    const simdi = async () => (await sira(s)).filter((k) => ilk.includes(k));
    const yerDegisti = ilk.map((k) => (k === a ? b : k === b ? a : k));
    await expect.poll(simdi).toEqual(yerDegisti);
    await page.keyboard.press('Escape');
    await expect(p).toHaveCount(0);

    await sirala(page, ag, async () => {
      await ac('/arkon/uretim?bolum=is-panosu');
      await hepsiniGoster(page);
      await expect.poll(simdi).toEqual(yerDegisti);
      return { s, yaz: () => s.locator(`[data-kayma="${a}"]`).dragTo(s.locator(`[data-kayma="${b}"]`)) };
    });
    await expect.poll(simdi).toEqual(ilk);
    // Öteki dizilişte iş kaybolmaz.
    const tumu = await sira(pano(page));
    await sutunSec(page, 'Makine');
    await hepsiniGoster(page);
    await expect.poll(async () => { const l = await sira(pano(page)); return tumu.filter((k) => l.filter((x) => x === k).length !== 1); }).toEqual([]);
    expect(ag.hatalar).toEqual([]);
  });

  test(`${String(genislik)} genişlikte sunucu sırayı reddederse kart yerinde kalır, nedeni yazar`, async ({ page, ac }, bilgi) => {
    test.skip(bilgi.project.name !== 'g1280', TEK_KOSU);
    await page.setViewportSize({ width: genislik, height: yukseklik });
    acilan = await ikiIsAc(page);
    await ac('/arkon/uretim?bolum=kuyruk');
    const { s, ilk, a } = await doluSutun(page);
    await page.route(/\/arkon\/kuyruk-sira\/sirala$/, (r) => r.fulfill({ status: 409, json: { kod: 'CAKISMA', mesaj: 'Sıra bu arada değişti (deneme)' } }));
    await s.locator(`[data-kayma="${a}"] .tc-ip-kart-ac`).focus();
    await page.keyboard.press('Alt+ArrowDown');
    await expect(page.getByText('Sıra bu arada değişti (deneme)').first()).toBeVisible();
    expect((await sira(s)).filter((k) => ilk.includes(k))).toEqual(ilk);
  });
}

for (const [genislik, yukseklik] of GENISLIKLER) {
  test(`${String(genislik)} genişlikte dört diziliş taşmaz, ayrıntı penceresi Escape ile kapanır`, async ({ page, ac, ag }) => {
    await page.setViewportSize({ width: genislik, height: yukseklik });
    await ac('/arkon/uretim?bolum=is-panosu');
    for (const d of ['İstasyon', 'Makine', 'Kişi', 'Durum', 'İstasyon']) {
      await sutunSec(page, d);
      await expect(pano(page)).toHaveAttribute('data-dizilim', { İstasyon: 'istasyon', Makine: 'makine', Kişi: 'kisi', Durum: 'durum' }[d]!);
      expect((await tasmaOlc(page)).belge, d).toBeLessThanOrEqual(0);
      expect(await page.locator('main.tc-kabuk-icerik').evaluate((e) => e.scrollWidth - e.clientWidth), d).toBeLessThanOrEqual(0);
    }
    await pano(page).locator('.tc-ip-kart-ac').first().click();
    const p = page.getByRole('dialog');
    await expect(p.getByRole('region', { name: 'Sıra' })).toBeVisible();
    // Kapalı sıra düğmesi odağı düşürmez; pencere yine klavyeyle kapanır.
    await p.getByRole('button', { name: 'En başa' }).focus();
    await page.keyboard.press('Escape');
    await expect(p).toHaveCount(0);
    expect(ag.hatalar).toEqual([]);
  });
}
