import { planSatirlari, SIKI, type AqlPlani } from '../aql.ts';
import type { CsvSutunlari } from '../muayene/csv.ts';
import type { Lot, Tedarikci } from '../tipler.ts';

type LotPlani = NonNullable<Lot['plan']>[string];

export type LotDegeri = Partial<Lot>;
export const SINIFLAR = ['Kritik', 'Majör', 'Minör'] as const;
export type Sinif = typeof SINIFLAR[number];

export { aqlMetni } from '../aql.ts';

// Uygulamadaki CSV sütunları (CSV_COLS.lot).
export const LOT_CSV: CsvSutunlari = [
  ['no', 'Kayıt no'], ['tarih', 'Tarih'], ['parcaNo', 'Parça no'], ['lotNo', 'Lot'], ['N', 'Parti'], ['seviye', 'Seviye'], ['siddet', 'Sıkılık'],
  ['kr', 'Kritik'], ['mj', 'Majör AQL'], ['mn', 'Minör AQL'], ['bKr', 'Bulunan kritik'], ['bMj', 'Bulunan majör'], ['bMn', 'Bulunan minör'],
  ['karar', 'Karar'], ['muayeneci', 'Muayeneci'],
];

export interface PlanHucresi { c: Sinif; a: string; p: AqlPlani | null }

// K0'ın plan satırları sınıf adıyla; eksik AQL boş metin olur (plan çıkmaz).
export function planHucreleri(N: unknown, seviye: string | undefined, cfg: { kr?: string; mj?: string; mn?: string }, sev: string): PlanHucresi[] {
  const satirlar = planSatirlari(Number(N), seviye ?? 'II', { kr: cfg.kr ?? '', mj: cfg.mj ?? '', mn: cfg.mn ?? '' }, sev);
  return satirlar.map((r) => ({ c: r.sinif, a: r.aql, p: r.plan }));
}

export const bulunanlar = (d: { bKr?: number | null; bMj?: number | null; bMn?: number | null }): Record<Sinif, number | null | undefined> => ({ Kritik: d.bKr, Majör: d.bMj, Minör: d.bMn });

// Kaydın sıkılığı açıldığı gün belirlenmiştir; sonraki lotlar değiştirmez.
export const lotSikiligi = (kayit: Lot): string => (kayit.siddet === SIKI ? SIKI : 'Normal');

const sayilarVar = (d: LotDegeri) => [d.bKr, d.bMj, d.bMn].every((x) => x != null);

// Uygulamadaki toplama: sıkılık, sınıf başına plan ve karar (sayılar girilmeden "Bekliyor").
export function lotTopla(d: LotDegeri, kayit: Lot): LotDegeri {
  const siddet = lotSikiligi(kayit);
  const rows = planHucreleri(d.N, d.seviye, d, siddet);
  const plan: Record<string, LotPlani> = {};
  rows.forEach((r) => { if (r.p) plan[r.c] = { kod: r.p.kodK, n: r.p.n, ac: r.p.ac, re: r.p.re, aql: r.a }; });
  const b = bulunanlar(d);
  const hepsi = rows.every((r) => r.p) && sayilarVar(d);
  const karar = hepsi ? (rows.every((r) => (b[r.c] ?? 0) <= r.p!.ac) ? 'Kabul' : 'Ret') : 'Bekliyor';
  return { ...d, siddet, plan, karar };
}

export function lotEksikleri(d: LotDegeri): { metin: string; adim: number; alan?: string }[] {
  return [
    ...(!(Number(d.N) >= 2) ? [{ metin: 'Geçerli bir parti büyüklüğü girin', adim: 0, alan: 'N' }] : []),
    ...(!sayilarVar(d) ? [{ metin: 'Bulunan uygunsuz sayılarını girin (yoksa 0)', adim: 2 }] : []),
  ];
}

export function lotKayitEngeli(d: LotDegeri, kayit: Lot): string | null {
  if (planHucreleri(d.N, d.seviye, d, lotSikiligi(kayit)).some((r) => !r.p)) return 'Geçerli bir parti büyüklüğü girin.';
  return sayilarVar(d) ? null : 'Her sınıf için bulunan uygunsuz sayısını girin (yoksa 0).';
}

export function retAciklamasi(d: LotDegeri): string {
  const b = bulunanlar(d);
  return SINIFLAR.filter((c) => d.plan?.[c] && (b[c] ?? 0) > (d.plan[c]!.ac ?? 0)).map((c) => `${c}: ${b[c]} bulundu (Ac ${d.plan![c]!.ac})`).join('; ');
}

export const tedarikciAdi = (sup: readonly Tedarikci[], id?: string) => (id ? sup.find((s) => s._id === id)?.ad : undefined) ?? 'İç üretim';

export const sikilikTonu = (st?: string) => (st === 'Normal' ? 'tamam' : st === SIKI ? 'uyari' : 'hata');
