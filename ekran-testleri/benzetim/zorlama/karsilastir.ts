import { havuzda } from './havuz.ts';
import { bitirilirMi, diziKos, ortamAc } from './kosucu.ts';
import type { DiziSonucu, Sinanan } from './kosucu.ts';
import type { KopyaVt } from './kopya.ts';
import { ureticiAc } from './uretici.ts';

// T31'in tohumları koşudan önce sabitlenmiştir; sonuca bakıp değiştirilmez. Üretici başka tohumlarla (1-24, 486101-486120) denenerek yazıldı.
export const KABUL_TOHUMLARI: readonly number[] = Array.from({ length: 20 }, (_, i) => 486_201 + i);
export const DIZI_UZUNLUGU = 60;

export interface TohumSonucu { tohum: number; sonuc: DiziSonucu | null; hata: string | null }

export function tohumlariKos(a: { sinanan: Sinanan; kopya: KopyaVt; ad: string; tohumlar: readonly number[]; isci: number; adimSayisi?: number; bildir?: (s: TohumSonucu) => void }): Promise<TohumSonucu[]> {
  return havuzda(a.tohumlar, a.isci, async (tohum, n) => {
    const s: TohumSonucu = { tohum, sonuc: null, hata: null };
    try {
      const o = await ortamAc(a.sinanan, a.kopya, `${a.ad}_${String(n)}`);
      try { s.sonuc = await diziKos(o, { uretici: ureticiAc(tohum), adimSayisi: a.adimSayisi ?? DIZI_UZUNLUGU, bitir: bitirilirMi(tohum) }); } finally { await o.kapat(); }
    } catch (hata) {
      s.hata = hata instanceof Error ? hata.message : String(hata);
    }
    a.bildir?.(s);
    return s;
  });
}
