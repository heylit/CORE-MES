// 4233 D1: gecikmenin kısa yazısı ve Gantt'taki gecikme kuyruğu (terminden plan bitişine). Saf; saat birimi plan saatidir.

// Kısa süre: yalnız en büyük birim (tablonun kısa fark rozetiyle aynı: sureYaz gibi çeyrek saate yuvarlanır, sonra gün aşağı, gün
// altı tam saat, saat altı dakika). Tam değer ayrıntıda ve ipucundadır.
export function kisaSure(saat: number): string {
  const a = Math.round(Math.abs(saat) * 4) / 4;
  if (a >= 24) return `${String(Math.floor(a / 24))} gün`;
  if (a >= 1) return `${String(Math.floor(a))} sa`;
  return `${String(Math.max(1, Math.round(a * 60)))} dk`;
}

export const kisaGecikme = (saat: number): string => `${kisaSure(saat)} geç`;

// Kuyruk: geç emirde termin ile plan bitişi arası. Termin ya da bitiş yoksa, bitiş terminde ya da önceyse kuyruk yoktur.
export interface GecikmeKuyrugu { bas: number; son: number; rozet: string }
export function gecikmeKuyrugu(termin: number | null, bitis: number | null): GecikmeKuyrugu | null {
  if (termin === null || bitis === null || !(bitis > termin + 1e-6)) return null;
  return { bas: termin, son: bitis, rozet: `+${kisaSure(bitis - termin)}` };
}
