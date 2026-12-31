// Okut sayfası kalktı (soru 90 a): eski adresler ve Stok Merkezi düğmeleri Malzeme · Teslim panelini istenen bölümde açar; `okut`
// kameralı açılış ekranıdır.
// İstek bir kez bekletilir: panel düğmesi sayfayla aynı anda kuruluyorsa olayı kaçırmaz, kurulunca alır.
import type { OkutModu } from './okutma-modlari.ts';

export type PanelSekmesi = 'okut' | 'al' | 'sepet' | 'et' | 'iste' | 'takip';
// `mod` paneli o okutma modunda açar (2022 b: okutarak yapılan iş yalnız paneldedir; eski sayfa adresi panele döner).
// `teslim` (4475 D3b): malzeme sayfasındaki bakiye satırından gelir; Elimdekiler'in teslim formu o yer ve satırla açılır.
// `is` (5812): Depo işlerindeki bitmiş işin eksisinden gelir; iş, eksiye düştüğü istasyon ve miktar da seçili açılır, konum listede yoksa eklenir.
export interface PanelTeslimi { konumId: number; malzemeId: number; partiId: number | null; statuId: number | null; is?: { uretimEmriId: number; istasyonId: number; konumKod: string; miktar: string } }
// `iste` (4646): terminal rotasındaki adımdan Malzeme iste; girdi seçili, teslim yeri adımın istasyonu, Adet alanı bir adetlik miktarla.
export interface PanelIstemi { malzemeId: number; kod: string | null; istasyonId: number; birAdet: string; birim: string | null; adet: number | null; etiket: string }
export interface PanelIstegi { sekme: PanelSekmesi; depoSepeti?: boolean; mod?: OkutModu; teslim?: PanelTeslimi; iste?: PanelIstemi }
export const MALZEME_PANELI_AC = 'tmi:malzeme-paneli-ac';

let bekleyen: PanelIstegi | null = null;
export function paneliAc(istek: PanelIstegi): void {
  bekleyen = istek;
  window.dispatchEvent(new CustomEvent(MALZEME_PANELI_AC));
}
export function bekleyenPanelIstegi(): PanelIstegi | null {
  const b = bekleyen;
  bekleyen = null;
  return b;
}
