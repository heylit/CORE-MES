// 5416: "Kim getirdi?" seçiminin kararları. Cevap kabulü durdurmaz; siparişte yazan değer işaretli gelir, kişi değiştirebilir.
import type { Tasima } from '#paylasilan/sozlesme/sevkiyat.ts';
import type { MalKabulGovdesi, MalKabulOzeti } from '#paylasilan/sozlesme/stok.ts';

export interface GetirenSecimi { kim: Tasima | null; aracId: number | null; soforKisiId: number | null }
export type GetirenOnerisi = Tasima | 'farkli' | null;
export const GETIREN_ADI: Record<Tasima, string> = { firma: 'Firma getirdi', biz: 'Bizim araç' };
export const aracAdi = (a: { ad: string; plaka: string | null }): string => [a.plaka, a.ad].filter(Boolean).join(' · ');

// Belgedeki siparişler aynı değeri söylüyorsa odur; farklı söylüyorlarsa kişi seçer.
export function getirenOnerisi(yazanlar: readonly (Tasima | null | undefined)[]): GetirenOnerisi {
  const degerler = new Set(yazanlar.filter((x) => x != null));
  return degerler.size > 1 ? 'farkli' : [...degerler][0] ?? null;
}
export const gecerliGetiren = (secim: GetirenSecimi | null, oneri: GetirenOnerisi): GetirenSecimi => secim ?? { kim: oneri === 'farkli' ? null : oneri, aracId: null, soforKisiId: null };
export const getirenAlanlari = ({ kim, aracId, soforKisiId }: GetirenSecimi): Pick<MalKabulGovdesi, 'getiren' | 'getirenAracId' | 'getirenSoforKisiId'> =>
  (kim === null ? {} : { getiren: kim, ...(kim === 'biz' ? { getirenAracId: aracId, getirenSoforKisiId: soforKisiId } : {}) });
export const yazilanSecim = (g: NonNullable<MalKabulOzeti['getiren']>): GetirenSecimi => ({ kim: g.kim, aracId: g.arac?.id ?? null, soforKisiId: g.sofor?.id ?? null });
export const getirenMetni = (g: NonNullable<MalKabulOzeti['getiren']>): string =>
  `Getiren: ${[`${g.kim === 'biz' ? 'bizim araç' : 'firma'}${g.arac === null ? '' : ` (${[g.arac.ad, g.arac.plaka].filter(Boolean).join(', ')})`}`, g.sofor === null ? null : `şoför ${g.sofor.ad}`].filter(Boolean).join(', ')}`;
