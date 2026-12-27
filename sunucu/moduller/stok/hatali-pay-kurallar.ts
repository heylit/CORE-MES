import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';

export interface GirdiPayi { malzemeId: number; statuId: number | null; miktar: bigint }
export interface PayKalemi { malzemeId: number; partiId: number; konumId: number; statuId: number | null; kalite: KaliteDurumu; miktar: bigint }
export interface LotSatiri { malzemeId: number; partiId: number; konumId: number; statuId: number | null; kaliteDurumu: KaliteDurumu; miktar: bigint }

// Planda aynı malzeme ve statü hem girdi hem taşınan olarak geçebilir; sayım ikisini mahsupla tek düşer: pay en büyüğüdür.
export function payBirlesik(pay: readonly GirdiPayi[]): GirdiPayi[] {
  const kalemler = new Map<string, GirdiPayi>();
  for (const k of pay) {
    const a = `${String(k.malzemeId)}|${String(k.statuId)}`;
    if ((kalemler.get(a)?.miktar ?? 0n) < k.miktar) kalemler.set(a, k);
  }
  return [...kalemler.values()].filter((k) => k.miktar > 0n);
}

// Payın her kalemi lotun tek satırından, yetenlerin en çoğundan alınır. Lotta hiç olmayan malzeme (lot dışı girdi) paya girmez; lotta olup
// yetmeyen varsa hiçbiri alınmaz: yarım pay, kararın düşümünü ikiye bölerdi.
export function payKalemleri(pay: readonly GirdiPayi[], satirlar: readonly LotSatiri[], lotMalzemeleri: ReadonlySet<number>): { kalemler: PayKalemi[] } | { eksik: number } {
  const kalemler: PayKalemi[] = [];
  for (const k of payBirlesik(pay)) {
    if (!lotMalzemeleri.has(k.malzemeId)) continue;
    const satir = satirlar.filter((b) => b.malzemeId === k.malzemeId && b.statuId === k.statuId && b.miktar >= k.miktar)
      .reduce<LotSatiri | null>((en, b) => (en === null || b.miktar > en.miktar ? b : en), null);
    if (satir === null) return { eksik: k.malzemeId };
    kalemler.push({ malzemeId: k.malzemeId, partiId: satir.partiId, konumId: satir.konumId, statuId: k.statuId, kalite: satir.kaliteDurumu, miktar: k.miktar });
  }
  return { kalemler };
}

// Bir kısmına karar: ayrılanın payı adet oranındadır, bölünmeyen artık kalanda durur; ikisinin toplamı bütündür.
export function payBolustur(kalemler: readonly PayKalemi[], ayrilan: number, kalan: number): { ayrilan: PayKalemi[]; kalan: PayKalemi[] } {
  const pay = kalemler.map((k) => ({ ...k, miktar: (k.miktar * BigInt(ayrilan)) / BigInt(ayrilan + kalan) }));
  return { ayrilan: pay.filter((k) => k.miktar > 0n), kalan: kalemler.map((k, i) => ({ ...k, miktar: k.miktar - pay[i]!.miktar })).filter((k) => k.miktar > 0n) };
}
