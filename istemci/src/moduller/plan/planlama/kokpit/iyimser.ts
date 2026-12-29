import type { PlanlamaCalismasi } from '../tipler.ts';
import type { KokpitIsi, KokpitModeli } from './kurallar.ts';
import type { Hareket } from './yazma-sirasi.ts';

// 3664: taşımanın önizlemesi alınmışsa itilen işler de yeni yerinde çizilir; sunucu planı dizince ekran sunucunun sonucunu gösterir.
export interface IyimserYer { tezgah: string; S: number; C: number }
export type IyimserKatman = Readonly<Record<string, IyimserYer>>;

export function iyimserKatman(isler: readonly { isId: string; tezgah: string; S: number; C: number }[]): IyimserKatman | null {
  if (isler.length === 0) return null;
  return Object.fromEntries(isler.map((x) => [x.isId, { tezgah: x.tezgah, S: x.S, C: x.C }]));
}

// 5518: saati daha hesaplanmamış taşımalar yeni yerinde çizilir; ikinci taşıma bu görünüme göre yapılır. Eski saat yeni yerde yazılmasın diye
// o işlerin saatleri binde birler basamağında tekil sayıya kaydırılır ve `saatsiz` kümesine girer; saat yazan işlev bu kümeyi "…" okur.
export const SAATSIZ = '…';
export interface TasimaGorunumu { m: KokpitModeli; saatsiz: ReadonlySet<number> }
const PAY = 1e-6;
export function hareketleriUygula(m0: KokpitModeli, l: readonly Hareket[]): TasimaGorunumu {
  if (l.length === 0) return { m: m0, saatsiz: new Set() };
  const isler: Record<string, KokpitIsi> = { ...m0.isler }, oynayan = new Set<string>();
  for (const h of l) {
    const k = h.komut;
    if (k.tur === 'sira') for (const id of h.emirler ?? []) for (const x of Object.values(isler)) if (x.job === id && !x.basladi && x.bitti !== true) oynayan.add(x.id);
    if (k.tur === 'tasi') {
      for (const [id, y] of Object.entries(h.katman ?? {})) { const x = isler[id]; if (x) { isler[id] = { ...x, m: y.tezgah, S: y.S, C: y.C }; oynayan.add(id); } }
      const x = isler[k.isId];
      if (x) { if (h.katman?.[k.isId] === undefined) isler[k.isId] = { ...x, m: k.tezgah, S: k.baslangic, C: k.baslangic + (x.C - x.S), kilitli: true }; oynayan.add(k.isId); }
    }
    if (k.tur === 'istasyon-sira' && h.yer !== undefined) {
      const x = isler[k.isId];
      if (x) { isler[k.isId] = siradakiYeri(isler, x, h.yer); oynayan.add(k.isId); }
    }
  }
  const saatsiz = new Set<number>();
  let n = 0;
  const tekil = (t: number): number => { n += 1; const y = t + n * PAY; saatsiz.add(y); return y; };
  // Sıralama bozulmasın: kaydırma, işlerin plandaki sırasıyla verilir.
  for (const x of [...oynayan].map((id) => isler[id]!).sort((a, b) => a.S - b.S)) isler[x.id] = { ...x, S: tekil(x.S), C: tekil(x.C) };
  const emirler = new Set([...oynayan].map((id) => isler[id]!.job));
  return { m: { ...m0, isler, emirler: m0.emirler.map((e) => (emirler.has(e.id) && e.bitis !== null ? { ...e, bitis: tekil(e.bitis) } : e)) }, saatsiz };
}
// Makinenin kuyruğunda komşusunun önü ya da ardı; komşu yoksa istenen saatten sonra başlayan ilk işin önü.
function siradakiYeri(isler: Readonly<Record<string, KokpitIsi>>, x: KokpitIsi, yer: NonNullable<Hareket['yer']>): KokpitIsi {
  const l = Object.values(isler).filter((y) => y.m === yer.tezgah && y.id !== x.id && y.bitti !== true).sort((a, b) => a.S - b.S);
  const i = yer.komsu === null ? l.findIndex((y) => y.S >= yer.baslangic - 1e-9) : l.findIndex((y) => y.id === yer.komsu) + (yer.once ? 0 : 1);
  const onceki = i < 0 ? l.at(-1) : l[i - 1], sonraki = i < 0 ? undefined : l[i];
  const istenen = yer.komsu === null ? yer.baslangic : onceki === undefined ? sonraki?.S ?? x.S : yer.once && sonraki ? sonraki.S : onceki.C;
  // İki komşunun başlangıçları arasında kalır: kuyruk başlangıç saatiyle dizilir.
  const alt = onceki?.S ?? -Infinity, ust = sonraki?.S ?? Infinity, S = istenen > alt && istenen < ust ? istenen : sonraki === undefined ? alt + 0.01 : onceki === undefined ? ust - 0.01 : (alt + ust) / 2;
  return { ...x, m: yer.tezgah, S, C: S + (x.C - x.S), kilitli: false };
}
// Elle sıraların bekleyen hâli: yazılmamış komut, sunucunun cevabı gelmeden sıra listelerinde görünür.
export function calismayaUygula(c: PlanlamaCalismasi, l: readonly Hareket[]): PlanlamaCalismasi {
  let w: Record<string, unknown> | null = null;
  for (const { komut: k } of l) {
    const once: Record<string, unknown> = w ?? { ...(c.w as Record<string, unknown> | undefined) };
    if (k.tur === 'sira') w = { ...once, sira: k.sira };
    const eski = (once['istSira'] ?? {}) as Record<string, readonly string[]>;
    if (k.tur === 'istasyon-sira') w = { ...once, istSira: { ...Object.fromEntries(Object.entries(eski).map(([t, s]) => [t, s.filter((id) => id !== k.isId)])), [k.tezgah]: k.sira } };
    if (k.tur === 'istasyon-sira-kaldir') w = { ...once, istSira: Object.fromEntries(Object.entries(eski).filter(([t]) => !k.tezgahlar.includes(t))) };
  }
  return w === null ? c : { ...c, w: w as PlanlamaCalismasi['w'] };
}

// Bayat planda (bekleyen değişiklik '*' ister) taşıma bütün planı yeniden dizer; kişi bunu önceden görür.
export const TUM_PLAN_NOTU = 'Tüm plan yeniden diziliyor; birkaç saniye sürebilir.';
export const tumPlanDiziliyor = (isler: readonly string[]): boolean => isler.includes('*');
