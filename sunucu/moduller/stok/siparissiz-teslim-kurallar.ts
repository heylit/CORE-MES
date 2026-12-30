// 5588 D2: alım kaleminden siparişsiz yazılmış teslimin iki kez girmiş olabileceği hâller. Yalnız gösterilir.
import { binde } from './kurallar.ts';

export interface TeslimSatiri { satirId: number; siparisSatirId: number | null; malKabulId: number; malKabulNo: string; zaman: string; malzemeId: number; miktar: string }
// malzemeId null: sipariş satırının kartı bilinmiyor, karşılaştırılamaz.
export interface TeslimSiparisi { id: number; siparisNo: string; bekler: boolean; malzemeId: number | null }
export interface SiparissizTeslimSonucu { tur: 'cift' | 'bagsiz'; siparisNo: string; siparistenGelen: bigint; kabuller: TeslimSatiri[] }

// Toplam siparişi aşmasa da listeye girer: 100'lük siparişin 50'lik teslimi iki kez girdiyse toplam 100'dür. Miktar yalnız ipucudur.
export function siparissizTeslimSonucu(t: Pick<TeslimSatiri, 'malzemeId'>, siparisler: readonly TeslimSiparisi[], siparisli: readonly TeslimSatiri[]): SiparissizTeslimSonucu | null {
  const nolar = (l: readonly TeslimSiparisi[]): string => [...new Set(l.map((s) => s.siparisNo))].join(', ');
  const kabuller = siparisli.filter((k) => k.malzemeId === t.malzemeId && siparisler.some((s) => s.id === k.siparisSatirId));
  if (kabuller.length > 0) {
    return { tur: 'cift', siparisNo: nolar(siparisler.filter((s) => kabuller.some((k) => k.siparisSatirId === s.id))), siparistenGelen: kabuller.reduce((n, k) => n + binde(k.miktar), 0n), kabuller };
  }
  const bekleyen = siparisler.filter((s) => s.bekler && (s.malzemeId === null || s.malzemeId === t.malzemeId));
  return bekleyen.length === 0 ? null : { tur: 'bagsiz', siparisNo: nolar(bekleyen), siparistenGelen: 0n, kabuller: [] };
}
