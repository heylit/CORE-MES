// 5657: emrin planlanan bitişinin saf kuralları. Zamanlar ms.
import { emrinBitisi } from './fason-donusu-kurallar.ts';

export interface EmirBitisi { bitis: number | null; enAz: number | null; eksikAdim: number; donusBilinmiyor: boolean }
const enBuyuk = (l: readonly number[]): number | null => (l.length === 0 ? null : Math.max(...l));

// Planlanacak işi (ya da sonda dış işi) olan emir. donus undefined: sonda dış iş yok; null: dönüşü bilinmiyor.
export function emrinPlanBitisi(isler: readonly number[], bitisler: ReadonlyMap<number, number>, donus: number | null | undefined): EmirBitisi {
  const yerler = isler.flatMap((id) => { const b = bitisler.get(id); return b === undefined ? [] : [{ isEmriId: id, bitis: b }]; });
  return {
    bitis: emrinBitisi({ isSayisi: isler.length, donusDk: donus }, yerler), enAz: enBuyuk([...yerler.map((y) => y.bitis), ...(donus == null ? [] : [donus])]),
    eksikAdim: isler.length - yerler.length, donusBilinmiyor: donus === null,
  };
}

// Birden çok emrin birlikte bitişi (dağıtılmış ana emir, sipariş kalemi): açık emirlerin en geçi, biri bilinmiyorsa null; açık emir kalmadıysa
// bitenlerin en geçi.
export function birlesikBitis(emirler: readonly (EmirBitisi & { bitti: boolean })[]): EmirBitisi {
  const acik = emirler.filter((e) => !e.bitti), l = acik.length > 0 ? acik : emirler;
  const dolu = l.flatMap((e) => (e.bitis === null ? [] : [e.bitis]));
  return {
    bitis: acik.length > 0 && dolu.length < l.length ? null : enBuyuk(dolu), enAz: enBuyuk(l.flatMap((e) => (e.enAz === null ? [] : [e.enAz]))),
    eksikAdim: l.reduce((t, e) => t + e.eksikAdim, 0), donusBilinmiyor: l.some((e) => e.donusBilinmiyor),
  };
}
