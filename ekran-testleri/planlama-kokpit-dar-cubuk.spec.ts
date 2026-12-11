import type { Page, Route } from '@playwright/test';
import { expect, tasmaOlc, test } from './ortak.ts';
import { durumCevabi, type DurumCevabi } from '#paylasilan/sozlesme/planlama.ts';

// Kart 4383: Kokpit Gantt'ta birkaç dakikalık iş (tek adetlik ilk parça gibi) dar çizilir; hemen ardından başlayan adımın çubuğu onu örtmez.
// Dar çubuk görünür, üstüne gelinince ve basılınca kendi adımı açılır; sonraki adım da kendi görünen yerinden basılır. Çalışma ve kaynak ağ
// katmanında uydurmadır (page.route, ORN- veri); yazma ucu çağrılmaz. Telefonda Gantt yoktur. Sayfa yatay taşmaz.
test.use({ hesap: 'ornek.yonetici' });

type Is = { job: string; m: string; S: number; C: number };
// S1 tek adetlik: 10:00'da Torna 6 dk (T1), hemen ardından Freze 30 dk (T2), sonra Taşlama üç saat (T1). S2 tek adımlı. S3-S8 dolgu.
const EK = ['S3', 'S4', 'S5', 'S6', 'S7', 'S8'] as const;
const ILK: Record<string, Is> = {
  'S1.a1': { job: 'S1', m: '1', S: 10, C: 10.1 }, 'S1.a2': { job: 'S1', m: '2', S: 10.1, C: 10.6 }, 'S1.a3': { job: 'S1', m: '1', S: 10.6, C: 13.6 },
  'S2.a1': { job: 'S2', m: '2', S: 18, C: 22 },
  ...Object.fromEntries(EK.map((id, i) => [`${id}.a1`, { job: id, m: String(1 + (i % 2)), S: 22 + 4 * i, C: 25 + 4 * i }])),
};
const calisma = (ops: Record<string, Is>) => ({
  surum: 2, dataVer: 3, w: { dondurma: 4 }, locks: {}, down: [], ekMesai: [],
  D: {
    meta: { baslangic: '2026-10-19' },
    siparisler: [{ id: 'S1', urun: 'U1', adet: 1, termin: '2026-10-22 17:00' }, ...['S2', ...EK].map((id) => ({ id, urun: 'U2', adet: 4, termin: '2026-10-22 17:00' }))],
    urunler: [
      { id: 'U1', ad: 'ORN-Deneme mil', rota: [
        { k: 'a1', ad: 'Torna', tezgahlar: [{ id: '1', cevrim: 60 }] },
        { k: 'a2', ad: 'Freze', bag: [['a1', 'FS']], tezgahlar: [{ id: '2', cevrim: 60 }] },
        { k: 'a3', ad: 'Taşlama', bag: [['a2', 'FS']], tezgahlar: [{ id: '1', cevrim: 60 }] },
      ] },
      { id: 'U2', ad: 'ORN-Deneme burc', rota: [{ k: 'a1', ad: 'Torna', tezgahlar: [{ id: '2', cevrim: 60 }] }] },
    ],
    tezgahlar: [{ id: '1', kod: 'ORN-T1', ad: 'Deneme torna' }, { id: '2', kod: 'ORN-F1', ad: 'Deneme freze' }],
    vardiyalar: [{ id: '1', bas: '08:00', bit: '16:00', molalar: [] }, { id: '2', bas: '16:00', bit: '00:00', molalar: [] }],
    calismaGunleri: { pzt: ['1', '2'], sal: ['1', '2'], car: ['1', '2'], per: ['1', '2'], cum: ['1', '2'], cmt: ['1'], paz: [] },
  },
  plan: { dataVer: 3, ops, warn: [], ozet: { wT: 0, T: 0, late: 0 }, J: Object.fromEntries(['S1', 'S2', ...EK].map((id) => [id, { C: Math.max(...Object.values(ops).filter((x) => x.job === id).map((x) => x.C)), T: 0 }])) },
});
const json = (r: Route, v: unknown) => r.fulfill({ json: v });
const EMIRLER = [['S1', 'ORN-EM-201'], ['S2', 'ORN-EM-202'], ...EK.map((id, i) => [id, `ORN-EM-${String(203 + i)}`] as const)] as const;
const kaynak = (): DurumCevabi => durumCevabi.parse({
  items: [], units: [], opdefs: [], wcs: [], stations: [], machines: [], people: [], routes: {}, routeRevs: [], fasonFirms: [],
  cal: { shifts: [{ id: '1', name: 'Örnek Gündüz', start: '08:00', end: '16:00', breaks: [], netDakika: 480 }], holidays: [] },
  emirler: {
    orders: EMIRLER.map(([id, no], i) => ({
      id, kayitNo: i + 1, no, itemId: '1', qty: 1, start: null, due: null, priority: 3, note: null, rev: null,
      parcaRev: null, parcaRevId: null, status: 'serbest', created: 0, doneAt: null, tur: 'seri', parentId: null, kol: null, birlestigiId: null, surum: 1,
    })),
    opStatus: {}, opProg: {}, opYer: {},
  },
  adimAdetleri: {}, maliyet: { yazabilir: true, malzeme: {}, istasyon: {}, kisi: {} }, statuses: [], moves: [], malzemeKesildi: false,
  calisanAdimlar: [], settings: { rule: 'oncelik', dir: 'ileri', buffer: 2, freezeDays: 2, peopleLimit: false, planDrafts: false },
  planCanli: { planSurumu: 1, sonCanliyaAlma: null, kuyruklar: [], planlanacak: [], adetler: {}, yersizBolmeler: [] },
  siparisBaglari: {},
});

async function sunucu(page: Page) {
  await page.route('**/api/plan/planlama-kaynagi', (r) => json(r, kaynak()));
  await page.route('**/api/plan/planlama-calismasi/duzenleyen', (r) => json(r, { kisiId: null, kisi: null, zaman: null, surum: null }));
  await page.route('**/api/plan/planlama-calismasi', (r) => json(r, { calisma: calisma(ILK), surum: 1 }));
  await page.route('**/api/plan/taslagim', (r) => json(r, { taslak: null, calisma: calisma(ILK), surum: 1 }));
}

async function ac(page: Page, yol: (y: string) => Promise<void>) {
  await sunucu(page);
  await page.clock.setSystemTime(new Date('2026-10-19T07:00:00+03:00'));
  await yol('/plan/kokpit');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  const karsilama = page.getByRole('button', { name: 'Başlayalım' });
  if (await karsilama.isVisible()) await karsilama.click();
  return kokpit;
}

const cubuk = (page: Page, id: string) => page.locator(`.tc-pyq-tahta [data-is="${id}"]`);
// Noktadaki en üst çubuğun adımı (basılan ya da üstüne gelinen çubuk budur).
const ustteki = (page: Page, x: number, y: number) => page.evaluate(([a, b]) => document.elementFromPoint(a!, b!)?.closest('[data-is]')?.getAttribute('data-is') ?? null, [x, y]);
async function kutu(page: Page, id: string) {
  const k = await cubuk(page, id).boundingBox();
  if (!k) throw new Error(`${id} görünmüyor`);
  return k;
}

test('Kokpit 4383: dar çubuk sonraki adımın altında kalmaz; basınca kendi adımı açılır, sonraki adım da kendi yerinden açılır', async ({ page, ac: yol }, bilgi) => {
  if (bilgi.project.name === 'g360') return;
  const kokpit = await ac(page, yol);
  await kokpit.getByRole('button', { name: 'Gün', exact: true }).click();
  await expect(page.locator('.tc-pyq-tahta')).toHaveAttribute('data-olcek', 'G');
  // Ölçek değişince tahta kendisi de kayar (yumuşak); çubuk ad sütununun sağında görünene kadar yeniden kaydırılır.
  await expect.poll(() => cubuk(page, 'S1.a1').evaluate((e) => {
    e.scrollIntoView({ block: 'center', inline: 'nearest' });
    const t = e.closest('.tc-pyq-tahta')!, bas = t.querySelector('.tc-pyq-bas')!.getBoundingClientRect(), r = e.getBoundingClientRect();
    if (r.left < bas.right + 24 || r.right > t.getBoundingClientRect().right - 24) { t.scrollLeft += r.left - bas.right - 60; return false; }
    return true;
  }), { timeout: 5_000 }).toBe(true);
  // Altı dakikalık Torna en az iç payı kadar çizilir; ardından başlayan Freze onun sağ yanına biner, örtmez.
  await expect(cubuk(page, 'S1.a1')).toHaveAttribute('data-dar', 'ust');
  await expect(cubuk(page, 'S1.a2')).toHaveAttribute('data-dar', 'alt');
  const [a1, a2] = [await kutu(page, 'S1.a1'), await kutu(page, 'S1.a2')];
  expect(a2.x).toBeLessThan(a1.x + a1.width);
  const orta = a1.y + a1.height / 2;
  for (const f of [0.2, 0.5, 0.8]) expect(await ustteki(page, a1.x + a1.width * f, orta)).toBe('S1.a1');
  expect(await ustteki(page, (a1.x + a1.width + a2.x + a2.width) / 2, orta)).toBe('S1.a2');

  // Üstüne gelince odak dar çubukta kalır (komşu vurgusu sonrakini öne almaz); basınca kendi adımının kartı açılır.
  await page.mouse.move(a1.x + a1.width / 2, orta);
  await expect(cubuk(page, 'S1.a1')).toHaveAttribute('data-odak', '');
  expect(await ustteki(page, a1.x + a1.width / 2, orta)).toBe('S1.a1');
  await page.mouse.click(a1.x + a1.width / 2, orta);
  await expect(cubuk(page, 'S1.a1')).toHaveAttribute('aria-pressed', 'true');
  const pano = page.locator('.tc-pyq-pano[data-kip="kart"]');
  await expect(pano).toContainText('Torna');
  const klasor = process.env['TMIV2_EKRAN_GORUNTU']?.trim();
  if (klasor) await page.screenshot({ path: `${klasor}/4383-dar-cubuk-${bilgi.project.name}.png` });

  // Sonraki adım görünen yerinden basılır; seçili olsa da dar çubuk üstte kalır.
  await page.mouse.click(a1.x + a1.width + 3, orta);
  await expect(cubuk(page, 'S1.a2')).toHaveAttribute('aria-pressed', 'true');
  await expect(pano).toContainText('Freze');
  expect(await ustteki(page, a1.x + a1.width / 2, orta)).toBe('S1.a1');

  // Freze'nin başı Torna'nın altında kalır; yazısı örtülen kadar içeriden başlar.
  await expect(cubuk(page, 'S1.a2')).toHaveAttribute('data-etiket-sol', '');
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
});
