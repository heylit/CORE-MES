import type { Page, Route } from '@playwright/test';
import { expect, tasmaOlc, test } from './ortak.ts';
import { durumCevabi, type DurumCevabi } from '#paylasilan/sozlesme/planlama.ts';

// Kart 4344: Kokpit Gantt'ta adım odağı. Üstüne gelinen ya da seçili adımın başlangıç ve bitişinde tahta boyunca çizgi, saat ekseninde
// tarih; önceki ve sonraki adımın çubuğu ve odağın okları öne çıkar. Çalışma ve kaynak ağ katmanında uydurmadır (page.route, ORN- veri);
// yazma ucu çağrılmaz. Telefonda Gantt yoktur. Sayfa hiçbir adımda yatay taşmaz.
test.use({ hesap: 'ornek.yonetici' });

type Is = { job: string; m: string; S: number; C: number };
// S1: Torna (T1) -> Freze (T2, bitince) -> Taşlama (T1, bitince; Freze bitmeden başlar: ters bağ). S2 tek adımlı.
const ILK: Record<string, Is> = {
  'S1.a1': { job: 'S1', m: '1', S: 8, C: 11 }, 'S1.a2': { job: 'S1', m: '2', S: 12, C: 16 }, 'S1.a3': { job: 'S1', m: '1', S: 15, C: 20 },
  'S2.a1': { job: 'S2', m: '2', S: 18, C: 22 },
};
const calisma = (ops: Record<string, Is>) => ({
  surum: 2, dataVer: 3, w: { dondurma: 4 }, locks: {}, down: [], ekMesai: [],
  D: {
    meta: { baslangic: '2026-10-19' },
    siparisler: [{ id: 'S1', urun: 'U1', adet: 8, termin: '2026-10-22 17:00' }, { id: 'S2', urun: 'U2', adet: 4, termin: '2026-10-22 17:00' }],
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
  plan: { dataVer: 3, ops, warn: [], ozet: { wT: 0, T: 0, late: 0 }, J: { S1: { C: 20, T: 0 }, S2: { C: 22, T: 0 } } },
});
const json = (r: Route, v: unknown) => r.fulfill({ json: v });
const EMIRLER = [['S1', 'ORN-EM-201'], ['S2', 'ORN-EM-202']] as const;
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
});
