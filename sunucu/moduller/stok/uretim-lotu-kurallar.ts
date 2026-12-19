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

// ---- Hazırlıkta doğum (D2, madde 11a) -------------------------------------------------------------------------------------------
// Biten hazırlık listesinde her lotlu isteğin karşılanan miktarı, aynı malzemenin toplanan adımlarına sırayla dağıtılır; her (adım, emir)
// parçası bir üretim lotudur (çift doğum anahtarı, T3). Aynı emrin aynı adımdan iki isteği tek lotta birleşir. Parça toplamı karşılanan
// toplamına eşittir ve hiçbir adımın toplananını aşmaz (Risk madde 11 notu 3). Miktarlar bin katı tam sayıdır (binde).
export interface LotAdimi { adimId: number; malzemeId: number; partiId: number | null; toplanan: bigint }
export interface LotIstegi { istekId: number; malzemeId: number; uretimEmriId: number; karsilanan: bigint }
export interface LotParcasi { adimId: number; malzemeId: number; partiId: number | null; uretimEmriId: number; miktar: bigint }
export function lotDagilimi(adimlar: readonly LotAdimi[], istekler: readonly LotIstegi[]): LotParcasi[] {
  const kalan = adimlar.map((a) => ({ ...a, kalan: a.toplanan > 0n ? a.toplanan : 0n }));
  const parcalar = new Map<string, LotParcasi>();
  for (const i of istekler) {
    let istenen = i.karsilanan;
    for (const a of kalan) {
      if (istenen <= 0n) break;
      if (a.malzemeId !== i.malzemeId || a.kalan <= 0n) continue;
      const m = a.kalan < istenen ? a.kalan : istenen;
      a.kalan -= m;
      istenen -= m;
      const anahtar = `${String(a.adimId)}:${String(i.uretimEmriId)}`;
      const p = parcalar.get(anahtar);
      if (p) p.miktar += m;
      else parcalar.set(anahtar, { adimId: a.adimId, malzemeId: a.malzemeId, partiId: a.partiId, uretimEmriId: i.uretimEmriId, miktar: m });
    }
  }
  return [...parcalar.values()];
}
export const LOT_AKISI_ESKI_YOL = 'Bu emir üretim lotu akışında; malzeme Hazırlık ile verilir.';
export const LOT_HEDEFI_ISTASYON = 'Üretim lotu depoda hazırlanır; teslim yerini depo konumu seçin. İstasyona Okut > Teslim et ile gider.';
export const LOT_KARISIK_LISTE = 'Üretim lotu istekleri ile eski akıştaki istekler aynı listede hazırlanmaz; ayrı liste açın.';
