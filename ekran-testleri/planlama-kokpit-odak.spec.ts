import type { Page, Route } from '@playwright/test';
import { expect, tasmaOlc, test } from './ortak.ts';
import { durumCevabi, type DurumCevabi } from '#paylasilan/sozlesme/planlama.ts';

// Kart 4344: Kokpit Gantt'ta adım odağı. Üstüne gelinen ya da seçili adımın başlangıç ve bitişinde tahta boyunca çizgi, saat ekseninde
// tarih; önceki ve sonraki adımın çubuğu ve odağın okları öne çıkar. Çalışma ve kaynak ağ katmanında uydurmadır (page.route, ORN- veri);
// yazma ucu çağrılmaz. Telefonda Gantt yoktur. Sayfa hiçbir adımda yatay taşmaz.
test.use({ hesap: 'ornek.yonetici' });

type Is = { job: string; m: string; S: number; C: number };
// S1: Torna (T1) -> Freze (T2, bitince) -> Taşlama (T1, bitince; Freze bitmeden başlar: ters bağ). S2 tek adımlı. S3-S8 tek adımlı dolgu
// (tahta ekranın altına kadar uzar; kartın alt kenar yerleşimi ölçülebilir).
const EK = ['S3', 'S4', 'S5', 'S6', 'S7', 'S8'] as const;
const ILK: Record<string, Is> = {
  'S1.a1': { job: 'S1', m: '1', S: 8, C: 11 }, 'S1.a2': { job: 'S1', m: '2', S: 12, C: 16 }, 'S1.a3': { job: 'S1', m: '1', S: 15, C: 20 },
  'S2.a1': { job: 'S2', m: '2', S: 18, C: 22 },
  ...Object.fromEntries(EK.map((id, i) => [`${id}.a1`, { job: id, m: String(1 + (i % 2)), S: 22 + 4 * i, C: 25 + 4 * i }])),
};
const calisma = (ops: Record<string, Is>) => ({
  surum: 2, dataVer: 3, w: { dondurma: 4 }, locks: {}, down: [], ekMesai: [],
  D: {
    meta: { baslangic: '2026-10-19' },
    siparisler: [{ id: 'S1', urun: 'U1', adet: 8, termin: '2026-10-22 17:00' }, ...['S2', ...EK].map((id) => ({ id, urun: 'U2', adet: 4, termin: '2026-10-22 17:00' }))],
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

const cizgi = (page: Page) => page.locator('.tc-pyq-tahta [data-odak-hiza]');
const et = (page: Page, k: 'bas' | 'bit') => page.locator('.tc-pyq-tahta [data-odak-et="' + k + '"]');
const cubuk = (page: Page, id: string) => page.locator(`.tc-pyq-tahta [data-is="${id}"]`);
// Çubuğun görünen sol ucuna gelinir (uzun çubuğun ortası tablonun altında kalabilir).
const ustuneGel = (page: Page, id: string) => cubuk(page, id).hover({ position: { x: 6, y: 6 } });
const bosaGel = async (page: Page) => { const k = await page.locator('.tc-pyq-tahta').boundingBox(); await page.mouse.move((k?.x ?? 0) + (k?.width ?? 0) - 4, (k?.y ?? 0) + (k?.height ?? 0) - 4); };

test('Kokpit 4344: adımın üstüne gelince hiza çizgileri ve eksende tarih, önceki ve sonraki adım ile oklar öne çıkar; imleç gidince silinir', async ({ page, ac: yol }, bilgi) => {
  if (bilgi.project.name === 'g360') return;
  await ac(page, yol);
  await expect(cubuk(page, 'S1.a2')).toBeVisible();
  await expect(cizgi(page)).toHaveCount(0);

  await ustuneGel(page, 'S1.a2');
  await expect(cizgi(page)).toHaveCount(2);
  // Tarih çubuğun kendi saatinden: başlangıç tam (gün ve saat), bitiş aynı gün olduğu için yalnız saat.
  await expect(et(page, 'bas')).toHaveText(/^19\.10 \S+ 12:00$/);
  await expect(et(page, 'bit')).toHaveText('16:00');
  // Çizgiler çubuğun iki kenarında (kısa çubuk okunur genişlikte çizilse de bitiş gerçek saattedir).
  const [b, c] = await Promise.all([cubuk(page, 'S1.a2').boundingBox(), cizgi(page).first().boundingBox()]);
  expect(Math.abs((c?.x ?? 0) - (b?.x ?? 0))).toBeLessThanOrEqual(2);
  await expect(cubuk(page, 'S1.a1')).toHaveAttribute('data-komsu', 'onceki');
  await expect(cubuk(page, 'S1.a3')).toHaveAttribute('data-komsu', 'sonraki');
  await expect(cubuk(page, 'S2.a1')).not.toHaveAttribute('data-komsu', /./);
  await expect(page.locator('.tc-pyq-oklar [data-ok][data-odak]')).toHaveCount(2);
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
  const klasor = process.env['TMIV2_EKRAN_GORUNTU']?.trim();
  if (klasor) await page.screenshot({ path: `${klasor}/4344-ustune-gel-${bilgi.project.name}.png` });

  // Ters bağ (Taşlama Freze bitmeden başlıyor): odak oku ters rengini korur.
  await ustuneGel(page, 'S1.a3');
  const ters = page.locator('.tc-pyq-oklar [data-ok][data-odak][data-ters]');
  await expect(ters).toHaveCount(1);
  const renk = await ters.evaluate((g) => [getComputedStyle(g).color, getComputedStyle(document.querySelector('.tc-pyq-tahta')!).getPropertyValue('--stop').trim()]);
  const kirmizi = await page.evaluate((v) => { const d = document.createElement('i'); d.style.color = v; document.body.append(d); const r = getComputedStyle(d).color; d.remove(); return r; }, renk[1] ?? '');
  expect(renk[0]).toBe(kirmizi);

  // Tek adımlı emir: çizgi ve tarih var, komşu ve ok yok.
  await ustuneGel(page, 'S2.a1');
  await expect(cizgi(page)).toHaveCount(2);
  await expect(page.locator('.tc-pyq-tahta [data-komsu]')).toHaveCount(0);
  await expect(page.locator('.tc-pyq-oklar [data-ok][data-odak]')).toHaveCount(0);

  await bosaGel(page);
  await expect(cizgi(page)).toHaveCount(0);
});

test('Kokpit 4344: seçili adımın hizası kalır, üstüne gelinen adım öne geçer ve imleç gidince seçiliye döner; kart kapatılınca çizgi kalır, Esc ile gider', async ({ page, ac: yol }, bilgi) => {
  if (bilgi.project.name === 'g360') return;
  await ac(page, yol);
  await cubuk(page, 'S1.a2').click({ position: { x: 6, y: 6 } });
  await bosaGel(page);
  await expect(cizgi(page)).toHaveCount(2);
  await expect(et(page, 'bas')).toHaveText(/12:00$/);
  await expect(cubuk(page, 'S1.a2')).toHaveAttribute('data-odak', '');

  await ustuneGel(page, 'S1.a3');
  await expect(et(page, 'bas')).toHaveText(/15:00$/);
  await bosaGel(page);
  await expect(et(page, 'bas')).toHaveText(/12:00$/);

  const pano = page.locator('.tc-pyq-pano[data-kip="kart"]');
  await expect(pano).toBeVisible();
  await pano.getByRole('button', { name: 'Adım bilgisini kapat' }).click();
  await expect(pano).toHaveCount(0);
  await expect(cizgi(page)).toHaveCount(2);

  await page.keyboard.press('Escape');
  await expect(cizgi(page)).toHaveCount(0);
});

// Taşırken odak olmaması birim testtedir (odak-hiza.test.ts odakCubugu): bu senaryoda çalışma salt okunurdur, taşıma kapalıdır.
test('Kokpit 4344: Ay ölçeğinde odak çizilmez', async ({ page, ac: yol }, bilgi) => {
  if (bilgi.project.name === 'g360') return;
  const kokpit = await ac(page, yol);
  await ustuneGel(page, 'S1.a2');
  await expect(cizgi(page)).toHaveCount(2);
  await kokpit.getByRole('button', { name: 'Ay', exact: true }).click();
  await expect(page.locator('.tc-pyq-tahta')).toHaveAttribute('data-olcek', 'A');
  const c = cubuk(page, 'S1.a2');
  if (await c.count()) await c.first().hover({ position: { x: 1, y: 1 }, force: true });
  await expect(cizgi(page)).toHaveCount(0);
  await expect(page.locator('.tc-pyq-tahta [data-odak-et]')).toHaveCount(0);
  const klasor = process.env['TMIV2_EKRAN_GORUNTU']?.trim();
  if (klasor) await page.screenshot({ path: `${klasor}/4344-ay-olcegi-${bilgi.project.name}.png` });
});

// D2: kart Gantt'ın görünen alt kenarında ince şerittir (geniş alanda tek satır); seçili çubuğu, odak oklarını ve eksendeki tarihleri örtmez.
// Seçili satır alt kenardaysa kart saat ekseninin hemen altına geçer. Dar Gantt alanında (768) bugünkü üç satırlık kart kalır.
const kesisir = (a: { x: number; y: number; width: number; height: number } | null, b: { x: number; y: number; width: number; height: number } | null): boolean =>
  !!a && !!b && a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
async function kartYeri(page: Page, id: string) {
  const pano = page.locator('.tc-pyq-pano[data-kip="kart"]');
  const [p, c, bas, bit, oklar] = await Promise.all([pano.boundingBox(), cubuk(page, id).boundingBox(), et(page, 'bas').boundingBox(), et(page, 'bit').boundingBox(),
    page.locator('.tc-pyq-oklar [data-ok][data-odak] path').evaluateAll((y) => y.map((e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; }))]);
  const alan = await page.evaluate(() => {
    const t = document.querySelector('.tc-pyq-tahta')!.getBoundingClientRect(), e = document.querySelector('.tc-pyq-tahta .tc-pyq-eksen')!.getBoundingClientRect();
    const b = document.querySelector('.tc-pyq-tahta .tc-pyq-bas')!.getBoundingClientRect();
    let alt = Math.min(t.bottom, document.documentElement.clientHeight);
    for (let a = document.querySelector('.tc-pyq-tahta')!.parentElement; a && a !== document.body; a = a.parentElement) if (/auto|scroll|hidden/.test(getComputedStyle(a).overflowY)) alt = Math.min(alt, a.getBoundingClientRect().bottom);
    return { alt, eksenAlt: e.bottom, gantEn: Math.min(t.right, document.documentElement.clientWidth) - b.right - 16 };
  });
  return { p, c, serit: await pano.getAttribute('data-serit') !== null, alan, orter: [kesisir(p, c), kesisir(p, bas), kesisir(p, bit), oklar.some((o) => kesisir(p, o))] };
}

test('Kokpit 4344: adım kartı tahtanın alt kenarında şerittir, seçili çubuğu, okları ve eksen tarihlerini örtmez; seçili satır alttaysa eksenin altına geçer', async ({ page, ac: yol }, bilgi) => {
  if (bilgi.project.name === 'g360') return;
  await ac(page, yol);
  // Kullanıcı Gantt'a kaydırmış olsun (768'de tahta ilk ekranda yalnız bir satır gösterir).
  await page.locator('.tc-pyq-tahta').evaluate((e) => { e.scrollIntoView({ block: 'start' }); });
  await cubuk(page, 'S1.a2').click({ position: { x: 6, y: 6 } });
  const pano = page.locator('.tc-pyq-pano[data-kip="kart"]');
  await expect(pano).toBeVisible();
  await bosaGel(page);
  await expect.poll(async () => {
    const o = await kartYeri(page, 'S1.a2');
    if (o.orter.some(Boolean)) return `örtüyor ${JSON.stringify(o.orter)}`;
    if (o.serit !== (o.alan.gantEn >= 560)) return `şerit ${String(o.serit)}, alan ${String(o.alan.gantEn)}`;
    if (Math.abs((o.p?.y ?? 0) + (o.p?.height ?? 0) - (o.alan.alt - 8)) > 2) return `alt kenarda değil ${JSON.stringify([o.p, o.alan])}`;
    return 'tamam';
  }, { timeout: 5_000 }).toBe('tamam');
  // Özet tahtanın yanındayken 1280'de saat alanı daralır ve kart üç satırdır; geniş ekranda şerittir.
  if (bilgi.project.name === 'g1280') {
    await page.setViewportSize({ width: 1600, height: 800 });
    await expect.poll(async () => { const o = await kartYeri(page, 'S1.a2'); return [o.serit, o.orter.some(Boolean)]; }).toEqual([true, false]);
    await page.setViewportSize({ width: 1280, height: 800 });
  }
  const klasor = process.env['TMIV2_EKRAN_GORUNTU']?.trim();
  if (klasor) await page.screenshot({ path: `${klasor}/4344-kart-alt-${bilgi.project.name}.png` });

  // Seçili satır görünen alt kenardaysa kart eksenin hemen altına geçer; yine seçili çubuğu örtmez.
  const altSatir = await page.evaluate(() => {
    const ekranAlt = document.documentElement.clientHeight;
    const s = [...document.querySelectorAll<HTMLElement>('.tc-pyq-tahta .tc-pyq-satir:not(.tc-pyq-eksen)')].filter((x) => x.querySelector('[data-is]') && x.getBoundingClientRect().bottom <= ekranAlt - 8 && x.getBoundingClientRect().top > 0).at(-1);
    return s?.querySelector('[data-is]')?.getAttribute('data-is') ?? null;
  });
  expect(altSatir).not.toBeNull();
  await cubuk(page, altSatir!).click({ position: { x: 6, y: 6 } });
  await bosaGel(page);
  const satirAlt = await cubuk(page, altSatir!).evaluate((e) => e.closest('.tc-pyq-satir')!.getBoundingClientRect().bottom);
  const ekran = page.viewportSize()!;
  await page.setViewportSize({ width: ekran.width, height: Math.ceil(satirAlt + 30) });
  await expect.poll(async () => {
    const o = await kartYeri(page, altSatir!);
    if (!o.p) return 'yok';
    if (o.orter[0]) return 'seçili çubuğu örtüyor';
    if (Math.abs(o.p.y - (o.alan.eksenAlt + 8)) > 2) return `eksen altında değil ${JSON.stringify([o.p, o.alan, o.c])}`;
    return 'tamam';
  }, { timeout: 5_000 }).toBe('tamam');
  if (klasor) await page.screenshot({ path: `${klasor}/4344-kart-eksen-alti-${bilgi.project.name}.png` });
  expect((await tasmaOlc(page)).belge).toBeLessThanOrEqual(0);
});
