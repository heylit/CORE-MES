// 4620: üretim lotunun numara kuralı. Saf; veritabanı ve saat yok. Kök numara ayardaki kalıptan (stok.uretim-lotu-no, sayaç yıla
// göre) gelir; bölme ve birleşme kökün harf sayacından, kalite ayrımı kökün K/H/W sayacından ek alır. Ek uzamaz: UL-2600123-C bölününce
// -D ve -E doğar, -C1 doğmaz; geçmiş soy tablosundadır (T5).

// I ve O rakamla, K/H/W kalite ekleriyle karışmasın diye atlanır (V4): 21 harf.
export const LOT_HARFLERI = 'ABCDEFGJLMNPQRSTUVXYZ' as const;
const TABAN = LOT_HARFLERI.length;
// İki harfe kadar (A..Z, AA..ZZ): ek sütununun biçimi bunu taşır.
export const LOT_HARF_SIRASI_EN_COK = TABAN + TABAN * TABAN;

export type LotEkTuru = 'bolme' | 'birlesme' | 'karantina' | 'hurda' | 'rework';
export const KALITE_EKI = { karantina: 'K', hurda: 'H', rework: 'W' } as const;

// Kökün ek sayaçları (stok_refakat_partisi.son_harf_sira, k_sira, h_sira, w_sira).
export interface KokSayaclari { harf: number; k: number; h: number; w: number }
export const BOS_SAYACLAR: KokSayaclari = { harf: 0, k: 0, h: 0, w: 0 };

// 1 -> A, 21 -> Z, 22 -> AA, 23 -> AB ... (iki basamaklı harf dizisi). Sınır dışında null: çağıran reddeder.
export function harfEki(sira: number): string | null {
  if (!Number.isInteger(sira) || sira < 1 || sira > LOT_HARF_SIRASI_EN_COK) return null;
  if (sira <= TABAN) return LOT_HARFLERI[sira - 1]!;
  const n = sira - TABAN - 1;
  return LOT_HARFLERI[Math.floor(n / TABAN)]! + LOT_HARFLERI[n % TABAN]!;
}

export const lotNoEkli = (kokNo: string, ek: string): string => `${kokNo}-${ek}`;

export type SonrakiEk = { tamam: true; ek: string; sayaclar: KokSayaclari } | { tamam: false; neden: string };

// Kökün sayaçlarından sıradaki ek. Kalite ekleri kök başına ayrı sayılır: ilk ayrım -K1, ikinci -K2; -K1'in kalite kararıyla doğan
// -H1/-W1 kökün H/W sayacından alır (karar -K1'in soyuna yazılır).
export function sonrakiEk(s: KokSayaclari, tur: LotEkTuru): SonrakiEk {
  if (tur === 'bolme' || tur === 'birlesme') {
    const ek = harfEki(s.harf + 1);
    if (ek === null) return { tamam: false, neden: `Lotun harf eki bitti (${String(LOT_HARF_SIRASI_EN_COK)} bölme ve birleşme). Yeni lot kökten açılmalı.` };
    return { tamam: true, ek, sayaclar: { ...s, harf: s.harf + 1 } };
  }
  const harf = KALITE_EKI[tur];
  const anahtar = harf === 'K' ? 'k' : harf === 'H' ? 'h' : 'w';
  const sira = s[anahtar] + 1;
  return { tamam: true, ek: `${harf}${String(sira)}`, sayaclar: { ...s, [anahtar]: sira } };
}
