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
const E = 1 / 3600;
export function hareketleriUygula(m0: KokpitModeli, l: readonly Hareket[]): TasimaGorunumu {
  if (l.length === 0) return { m: m0, saatsiz: new Set() };
  const isler: Record<string, KokpitIsi> = { ...m0.isler }, oynayan = new Set<string>();
  for (const h of l) {
    const k = h.komut;
    if (k.tur === 'sira') for (const id of h.emirler ?? []) for (const x of Object.values(isler)) if (x.job === id && !x.basladi && x.bitti !== true) oynayan.add(x.id);
    if (k.tur === 'tasi') {
      for (const [id, y] of Object.entries(h.katman ?? {})) { const x = isler[id]; if (x) { isler[id] = { ...x, m: y.tezgah, S: y.S, C: y.C }; oynayan.add(id); } }
      const x = isler[k.isId];
      if (x) { if (h.katman?.[k.isId] === undefined) isler[k.isId] = { ...x, m: k.tezgah, S: k.baslangic, C: k.baslangic + (x.C - x.S), kilitli: true }; oynayan.add(k.isId); if (h.katman?.[k.isId] === undefined && !x.fason) ardinaKaydir(isler, k.isId, oynayan); }
    }
    if (k.tur === 'istasyon-sira' && h.yer !== undefined) {
      const x = isler[k.isId];
      if (x) { isler[k.isId] = siradakiYeri(isler, x, h.yer); oynayan.add(k.isId); ardinaKaydir(isler, k.isId, oynayan); }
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
  const onceki = i < 0 ? l.at(-1) : l[i - 1], sonraki = i < 0 ? undefined : l[i], istenen = yer.komsu === null ? yer.baslangic : yer.once ? sonraki?.S ?? x.S : onceki?.C ?? x.S;
  const S = Math.max(istenen, onceki?.C ?? -Infinity);
  return { ...x, m: yer.tezgah, S, C: S + (x.C - x.S), kilitli: false };
}
// Taşınan işin üstüne geldiği işler sıralarını koruyup arkasına kayar: çubuklar üst üste binip satırı büyütmez. Yeri sabit iş oynamaz.
function ardinaKaydir(isler: Record<string, KokpitIsi>, id: string, oynayan: Set<string>): void {
  const x = isler[id]!, ayni = Object.values(isler).filter((y) => y.m === x.m && y.id !== id && y.bitti !== true && !y.fason).sort((a, b) => a.S - b.S);
  const sabit = ayni.filter((y) => y.basladi || y.kilitli);
  let an = x.C;
  for (const y of ayni.filter((z) => !z.basladi && !z.kilitli && z.C > x.S + E)) {
    if (y.S >= an - E) break;
    const sure = y.C - y.S;
    for (const s of sabit) if (s.S < an + sure - E && s.C > an + E) an = s.C;
    isler[y.id] = { ...y, S: an, C: an + sure }; oynayan.add(y.id); an += sure;
  }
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
