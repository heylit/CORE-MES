// 5818: müşteriden dönenin yerine açılan emrin getirdiği (biten işler) ve getireceği (açık işler) sağlam adet (saf). Telafi hurdanın yerini
// tutar: ikisi birlikte istenen adedi aşmaz.
export interface YerineIsi { durum: string; telafi: boolean; adet: number; saglam: number | null }
export function yerineAdetleri(isler: readonly YerineIsi[]): { biten: number; acik: number } {
  const sayilan = isler.filter((e) => e.durum !== 'iptal');
  const istenen = sayilan.filter((e) => !e.telafi).reduce((t, e) => t + e.adet, 0);
  const biten = Math.min(istenen, sayilan.reduce((t, e) => t + (e.durum === 'bitti' ? e.saglam ?? 0 : 0), 0));
  return { biten, acik: Math.min(istenen - biten, sayilan.reduce((t, e) => t + (e.durum === 'bitti' ? 0 : e.adet), 0)) };
}
