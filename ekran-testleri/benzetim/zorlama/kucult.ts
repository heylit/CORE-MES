import { havuzda } from './havuz.ts';
import type { Adim } from './uretici.ts';
import type { Ihlal } from './kosucu.ts';

// Ölçüt: kısa dizi aynı kuralı aynı satırda bozar. Başka kuralı ya da başka satırı bozan kısa dizi ayrı bir hatadır, bunun kısası sayılmaz (T30).
export const ayniIhlal = (hedef: Pick<Ihlal, 'kural' | 'yer'>, bulunan: readonly Ihlal[]): boolean => bulunan.some((i) => i.kural === hedef.kural && i.yer === hedef.yer);

export interface KucultmeAyari {
  // Dizi temiz kopyada hâlâ aynı ihlali veriyor mu.
  bozarMi(dizi: readonly Adim[], isci: number): Promise<boolean>;
  isci?: number;
  // Süre dolunca eldeki en kısa hâl döner.
  sureMs?: number;
  simdi?: () => number;
}
export interface Kucultme { dizi: Adim[]; deneme: number; tamam: boolean }

export async function kucult(dizi: readonly Adim[], a: KucultmeAyari): Promise<Kucultme> {
  const simdi = a.simdi ?? Date.now;
  const son = simdi() + (a.sureMs ?? Number.POSITIVE_INFINITY);
  const isci = a.isci ?? 1;
  let deneme = 0;
  let eldeki = [...dizi];
  const gorulen = new Map<string, boolean>();
  // Adaylar demet demet denenir; demette en öndeki tutan aday alınır, sonuç işçi sayısına göre oynamaz.
  const ilkTutan = async (adaylar: readonly Adim[][]): Promise<Adim[] | null> => {
    for (let i = 0; i < adaylar.length && simdi() < son; i += isci) {
      const demet = adaylar.slice(i, i + isci);
      const sonuc = await havuzda(demet, isci, async (d, n) => {
        const anahtar = JSON.stringify(d);
        const bilinen = gorulen.get(anahtar);
        if (bilinen !== undefined) return bilinen;
        deneme += 1;
        const s = d.length > 0 && await a.bozarMi(d, n);
        gorulen.set(anahtar, s);
        return s;
      });
      const k = sonuc.indexOf(true);
      if (k >= 0) return demet[k] ?? null;
    }
    return null;
  };

  // Önce büyük parçalar atılır, tutmayınca parça yarıya iner (ddmin); tek adıma inince hiçbir adım atılamıyorsa dizi en kısadır.
  for (let parca = Math.max(1, Math.floor(eldeki.length / 2)); simdi() < son;) {
    const adaylar: Adim[][] = [];
    for (let bas = 0; bas < eldeki.length; bas += parca) adaylar.push([...eldeki.slice(0, bas), ...eldeki.slice(bas + parca)]);
    const tutan = await ilkTutan(adaylar);
    if (tutan !== null) {
      eldeki = tutan;
      parca = Math.min(parca, Math.max(1, Math.floor(eldeki.length / 2)));
    } else if (parca === 1) break;
    else parca = Math.max(1, Math.floor(parca / 2));
  }
  // Sonra seçimler sadeleşir: sıfır ilk adayı ve en sık adedi seçer. Adım sayısı değişmez.
  for (let i = 0; i < eldeki.length && simdi() < son; i += 1) {
    const adim = eldeki[i] as Adim;
    if (adim.secim.every((x) => x === 0)) continue;
    const yerine = (secim: number[]): Adim[] => eldeki.map((x, k) => (k === i ? { ...x, secim } : x));
    const tutan = await ilkTutan([yerine(adim.secim.map(() => 0)), ...adim.secim.flatMap((x, k) => (x === 0 ? [] : [yerine(adim.secim.map((y, m) => (m === k ? 0 : y)))]))]);
    if (tutan === null) continue;
    eldeki = tutan;
    if (tutan[i]?.secim.some((x) => x !== 0) === true) i -= 1;
  }
  return { dizi: eldeki, deneme, tamam: simdi() < son };
}

export const TEKRAR_SAYISI = 3;
// Kısalan dizi ancak temiz kopyada üst üste üç kez aynı ihlali verirse kalıcı senaryo olur.
export async function dogrula(dizi: readonly Adim[], a: KucultmeAyari): Promise<number> {
  const s = await havuzda(Array.from({ length: TEKRAR_SAYISI }, () => dizi), a.isci ?? 1, (d, n) => a.bozarMi(d, n));
  return s.filter(Boolean).length;
}
