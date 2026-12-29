// Kural dosyalarının kendi aralarında kullandığı küçük yardımcılar; dışarıya açılmaz.
import type { TeslimRotaAdimi } from './ortak.ts';

export const sktSirasi = (a: string | null, b: string | null): number => (a === b ? 0 : a === null ? 1 : b === null ? -1 : a < b ? -1 : 1);

// ---- Emir tamamlama (EK "Stok ve tamamlama"; ilk sistemde "Tamamla ve stokta") ----------------------------------
// Brüt ihtiyaç dört ondalıkla gelir; malzeme başına toplanır ve stoğun üç ondalığına yukarı yuvarlanır (eksik düşülmez).
export const DORT_ONDALIK = /^(\d+)(?:\.(\d{1,4}))?$/;
export const kismiMetni = (k: { yolda: string; kalan: string }): string => `${k.yolda} yolda, ${k.kalan} kaldı`;
export const enAzi = (a: bigint, b: bigint): bigint => (a < b ? a : b);
export const rotaSirasi = <A extends TeslimRotaAdimi>(adimlar: readonly A[]): A[] => [...adimlar].sort((a, b) => a.sira - b.sira || a.opNo - b.opNo);
