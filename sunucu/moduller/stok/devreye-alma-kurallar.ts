// 4760: devreye alma önizlemesinin saf hesapları. Miktarlar binde.

// Önünde bekleyen parçanın farkı. gereken: geçmiş adedin işaretli plan miktarı (artı: önünde kalmalı, eksi: tüketilmiş); yazilmis: daha
// önce yazılmış devir; elle: emrin partisine elle çevrilmiş. Elle yazım yalnız eksiği kapatır, tek başına fazla doğurmaz (4679).
export function onFarki(g: { gereken: bigint; yazilmis: bigint; elle: bigint }): { yon: 'eksik' | 'fazla'; miktar: bigint; elleKapatan: bigint } | null {
  const f = g.gereken - g.yazilmis;
  if (f === 0n) return null;
  if (f < 0n) return { yon: 'fazla', miktar: -f, elleKapatan: 0n };
  const elle = g.elle <= 0n ? 0n : g.elle < f ? g.elle : f;
  return f === elle ? null : { yon: 'eksik', miktar: f - elle, elleKapatan: elle };
}

// Miktarın parça karşılığı, aynı planın oranıyla (adet parça planMiktari eder); en yakın tam parça.
export function miktarinAdedi(miktar: bigint, adet: number, planMiktari: bigint): number {
  if (planMiktari <= 0n) return 0;
  const p = (miktar < 0n ? -miktar : miktar) * BigInt(adet) * 2n + planMiktari;
  const n = Number(p / (planMiktari * 2n));
  return miktar < 0n ? -n : n;
}

// Adaylardan sırayla en çok istenen kadar; tavan: emrin kullanabileceği üst sınır (başka emre ayrılan dışarıda).
export interface KaynakAdayi { konumId: number; partiId: number | null; serbest: bigint }
export function kaynaktanSec<T extends KaynakAdayi>(adaylar: readonly T[], istenen: bigint, tavan: bigint): { secilen: (T & { alinan: bigint })[]; eksik: bigint } {
  let kalan = istenen < tavan ? istenen : tavan;
  const secilen: (T & { alinan: bigint })[] = [];
  for (const a of adaylar) {
    if (kalan <= 0n) break;
    const alinan = a.serbest < kalan ? a.serbest : kalan;
    if (alinan <= 0n) continue;
    secilen.push({ ...a, alinan });
    kalan -= alinan;
  }
  const toplam = secilen.reduce((t, x) => t + x.alinan, 0n);
  return { secilen, eksik: istenen > toplam ? istenen - toplam : 0n };
}
