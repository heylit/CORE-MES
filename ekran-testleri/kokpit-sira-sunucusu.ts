import type { Locator, Page, Route } from '@playwright/test';
import { bakisSec, kipSec } from './kokpit-gorunum.ts';
import { expect } from './ortak.ts';

// 5518 ekran testlerinin uydurma çalışması ve taslak sunucusu (ORN- veri, ağ katmanında; veritabanına yazılmaz).
export type Is = { job: string; m: string; S: number; C: number; act?: 1 };
export type Komut = { tur: string } & Record<string, unknown>;
type Hal = { ops: Record<string, Is>; locks: Record<string, unknown> };
// M1: A 12-18, B 18-24, C 24-30.3 (saati çeyrekte değil); M2: süren E 8-14, D 14-20, canlıda sabit K 20-26.
export const ILK: Record<string, Is> = {
  'A.a1': { job: 'A', m: 'M1', S: 12, C: 18 }, 'B.a1': { job: 'B', m: 'M1', S: 18, C: 24 }, 'C.a1': { job: 'C', m: 'M1', S: 24.3, C: 30.3 },
  'E.a1': { job: 'E', m: 'M2', S: 8, C: 14, act: 1 }, 'D.a1': { job: 'D', m: 'M2', S: 14, C: 20 }, 'K.a1': { job: 'K', m: 'M2', S: 20, C: 26 },
};
const CANLI = { 'K.a1': { m: 'M2', S: 20 } };
const EMIR = ['A', 'B', 'C', 'D', 'E', 'K'];
const plan = (ops: Record<string, Is>) => ({ dataVer: 3, ops, warn: [], ozet: { wT: 0, T: 0, late: 0 }, J: Object.fromEntries(EMIR.map((j) => [j, { C: Math.max(...Object.values(ops).filter((o) => o.job === j).map((o) => o.C)), T: 0 }])) });
const calisma = (h: Hal, termin: Record<string, string> = {}) => ({
  surum: 2, dataVer: 3, w: { dondurma: 0 }, locks: h.locks, down: [], ekMesai: [],
  D: {
    meta: { baslangic: '2026-10-19' },
    siparisler: EMIR.map((id) => ({ id, urun: 'U1', adet: 6, termin: termin[id] ?? '2026-10-23 17:00' })),
    urunler: [{ id: 'U1', ad: 'ORN-Deneme burc', rota: [{ k: 'a1', ad: 'Torna', tezgahlar: [{ id: 'M1', cevrim: 60 }, { id: 'M2', cevrim: 60 }] }] }],
    tezgahlar: [{ id: 'M1', kod: 'ORN-T1', ad: 'Deneme torna 1' }, { id: 'M2', kod: 'ORN-T2', ad: 'Deneme torna 2' }],
    vardiyalar: [{ id: '1', bas: '00:00', bit: '23:59', molalar: [] }],
    calismaGunleri: { pzt: ['1'], sal: ['1'], car: ['1'], per: ['1'], cum: ['1'], cmt: ['1'], paz: [] },
  },
  plan: plan(h.ops),
});
const json = (r: Route, v: unknown) => r.fulfill({ json: v });
// Uydurma dizme: sıradaki işler listedeki sırayla, ardından ötekiler; makine 12'den başlar, kilitli ve süren iş yerinde kalır.
export function oynat(l: readonly Komut[]): Hal {
  let h: Hal = { ops: ILK, locks: CANLI };
  for (const k of l) {
    const id = String(k['isId']);
    if (k.tur === 'tasi') {
      const m = String(k['tezgah']), S = Number(k['baslangic']), x = h.ops[id]!;
      h = { ops: { ...h.ops, [id]: { ...x, m, S, C: S + (x.C - x.S) } }, locks: { ...h.locks, [id]: { m, S } } };
    }
    if (k.tur === 'sabitleme-coz' || k.tur === 'istasyon-sira') h = { ...h, locks: Object.fromEntries(Object.entries(h.locks).filter(([x]) => x !== id)) };
    if (k.tur === 'istasyon-sira') {
      const m = String(k['tezgah']), sira = k['sira'] as string[], ops = { ...h.ops, [id]: { ...h.ops[id]!, m } };
      const kalan = Object.keys(ops).filter((x) => ops[x]!.m === m && !sira.includes(x)).sort((a, b) => ops[a]!.S - ops[b]!.S);
      let an = 12;
      for (const x of [...sira, ...kalan]) { const sure = ops[x]!.C - ops[x]!.S; ops[x] = { ...ops[x]!, S: an, C: an + sure }; an += sure; }
      h = { ...h, ops };
    }
  }
  return h;
}
const DEGER = '00000000-0000-4000-8000-000000005518';
// dizmeli: yazılan komut planı hesap gelene kadar eskitir (gerçek sunucu gibi saatler ancak dizince değişir). komut ve hesap: isteği cevaplayan
// ya da bekleten kanca; true dönerse istek orada bitmiştir.
type Kanca<T> = ((x: T, r: Route) => Promise<boolean> | boolean) | null;
export async function sunucu(page: Page, dizmeli = false) {
  const s = {
    surum: 0, satirlar: [] as { komut: Komut; ne: string; t: number; hata: null; uyari?: string }[], komutlar: [] as Komut[], onizleme: 0, hesap: 0,
    komutKancasi: null as Kanca<Komut>, hesapKancasi: null as Kanca<number>, geriKancasi: null as (() => Promise<void>) | null, termin: {} as Record<string, string>,
    // Hesabın bir işi istenen yere koyamadığı hâl: işin dizilince aldığı başlangıç.
    kayan: {} as Record<string, number>,
  };
  const dizilen = () => { const i = s.satirlar.findLastIndex((x) => x.komut.tur === 'diz'); return dizmeli ? s.satirlar.slice(0, i + 1) : s.satirlar; };
  const kaydir = (h: Hal): Hal => ({ ...h, ops: Object.fromEntries(Object.entries(h.ops).map(([id, x]) => { const S = s.kayan[id]; return [id, S === undefined ? x : { ...x, S, C: S + (x.C - x.S) }]; })) });
  const hal = () => { const l = dizilen(), h = oynat(l.map((x) => x.komut)); return l.some((x) => x.komut.tur === 'diz') ? kaydir(h) : h; }, tam = () => oynat(s.satirlar.map((x) => x.komut));
  const bayat = () => dizmeli && s.satirlar.length > 0 && s.satirlar.at(-1)!.komut.tur !== 'diz';
  const cevap = () => ({ taslak: s.satirlar.length === 0 ? null : { surum: s.surum, tabanSurum: 1, satirlar: s.satirlar }, calisma: { ...calisma({ ops: hal().ops, locks: tam().locks }, s.termin), ...(bayat() ? { dataVer: 4 } : {}) }, surum: 1, ortakKilitli: Object.keys(CANLI).filter((x) => hal().locks[x] !== undefined) });
  const yaz = (komut: Komut, ne: string) => { s.satirlar.push({ komut, ne, t: 0, hata: null }); s.surum += 1; };
  await page.route('**/api/plan/planlama-calismasi/duzenleyen', (r) => json(r, { kisiId: null, kisi: null, zaman: null, surum: null }));
  await page.route('**/api/plan/planlama-calismasi/gonderme-onizlemesi', (r) => json(r, { kapali: [], kilitYetkisi: true, oneri: null, oneriNedeni: null, ihlaller: [] }));
  await page.route('**/api/plan/planlama-calismasi', (r) => json(r, { calisma: calisma({ ops: ILK, locks: CANLI }, s.termin), surum: 1 }));
  await page.route('**/api/plan/planlama-calismasi/is-tasi-onizlemesi?*', (r) => {
    s.onizleme += 1;
    const q = new URL(r.request().url()).searchParams, id = q.get('isId') ?? '', S = Number(q.get('baslangic')), x = hal().ops[id]!;
    return json(r, { calismaSurumu: 1, gecerli: true, ileti: null, isler: [{ isId: id, tezgah: q.get('tezgah'), S, C: S + (x.C - x.S), eskiTezgah: x.m, eskiS: x.S, tur: 'tasinan' }] });
  });
  await page.route('**/api/plan/taslagim', (r) => json(r, cevap()));
  await page.route('**/api/plan/taslagim/komut', async (r) => { const k = (r.request().postDataJSON() as { komut: Komut }).komut; s.komutlar.push(k); if (await s.komutKancasi?.(k, r)) return; yaz(k, `${k.tur} ${String(k['isId'] ?? '')}`); return json(r, cevap()); });
  await page.route('**/api/plan/taslagim/geri-al', async (r) => { await s.geriKancasi?.(); if (!dizmeli) while (s.satirlar.at(-1)?.komut.tur === 'diz') s.satirlar.pop(); s.satirlar.pop(); s.surum += 1; return json(r, cevap()); });
  await page.route('**/api/plan/taslagim/diz', (r) => { yaz({ tur: 'diz', isler: ['*'] }, 'Plan yeniden dizildi'); return json(r, cevap()); });
  await page.route('**/api/plan/taslagim/degerlendirme', async (r) => { s.hesap += 1; if (await s.hesapKancasi?.(s.hesap, r)) return; await json(r, { is: DEGER }); });
  await page.route(`**/api/plan/planlama-degerlendirmesi/${DEGER}`, (r) => json(r, { durum: 'bitti', cevap: { calismaSurumu: 1, dataVer: 3, baslangic: '2026-10-19', simdi: 10, maliyetGorunur: false, sonuc: { tur: 'plan-uygula', plan: plan(tam().ops) } } }));
  return Object.assign(s, { yaz, cevap });
}
export async function ac5518(page: Page, ac: (yol: string) => Promise<unknown>): Promise<{ kokpit: Locator; tahta: Locator }> {
  await page.clock.setSystemTime(new Date('2026-10-19T10:00:00+03:00'));
  await ac('/plan/kokpit');
  const kokpit = page.locator('.tc-pyq');
  await expect(kokpit).toBeVisible({ timeout: 20_000 });
  const karsilama = page.getByRole('button', { name: 'Başlayalım' });
  if (await karsilama.isVisible()) await karsilama.click();
  await bakisSec(kokpit, 'İstasyonlar'); await kipSec(kokpit, 'Gantt');
  const tahta = kokpit.locator('.tc-pyq-tahta').first();
  await expect(tahta.locator('[data-is="A.a1"]')).toBeVisible();
  return { kokpit, tahta };
}
