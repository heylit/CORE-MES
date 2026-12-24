import type { MiktarOnayi } from '#paylasilan/sozlesme/stok.ts';
import { binde, bindenMetin } from './kurallar.ts';

// Siparişsiz satırda karşılaştıracak sipariş yoktur; ölçü malzemenin eski alımlarıdır (4927). Fazladan yazılmış bir sıfır ya da miktar yerine
// yazılmış belge numarası bu sınırı aşar, olağan parti farkı aşmaz.
export const OLAGANDISI_KAT = 10n;
export interface OlagandisiSatir { malzemeId: number; miktar: string; enBuyuk: string }

// Siparişe, fason işine, sevk kalemine ya da iadenin geldiği sevke bağlı satırın miktarı o kayıtla karşılaştırılır; burada yalnız bağsız satır ölçülür.
export const bagsizSatirlar = <T extends { siparisSatirId?: unknown; fason?: unknown; fasonIsi?: unknown; sevkKalemiId?: unknown; iade?: { sevkHareketId: unknown } | undefined }>(satirlar: readonly T[]): T[] =>
  satirlar.filter((s) => s.siparisSatirId === undefined && s.fason === undefined && s.fasonIsi === undefined && s.sevkKalemiId === undefined && (s.iade?.sevkHareketId ?? null) === null);
const enBuyukler = (satirlar: readonly { malzemeId: number; miktar: string }[]): Map<number, bigint> => {
  const m = new Map<number, bigint>();
  for (const s of satirlar) { const b = binde(s.miktar); if (b > (m.get(s.malzemeId) ?? 0n)) m.set(s.malzemeId, b); }
  return m;
};
// Satır satır bakılır, belge toplamına değil: on ayrı lot tek tek olağansa toplamı sorulmaz. olcu: malzemenin bu belge dışındaki en büyük
// kabulü; yoksa (ilk kabul) sorulmaz. duzeltilen: düzeltilen belgenin satırları; kişinin önceden kaydettiği miktar yeniden sorulmaz.
export function olagandisiMiktarlar(
  satirlar: readonly { malzemeId: number; miktar: string }[], olcu: ReadonlyMap<number, string>, duzeltilen: readonly { malzemeId: number; miktar: string }[] = [],
): OlagandisiSatir[] {
  const eski = enBuyukler(duzeltilen);
  return [...enBuyukler(satirlar)].flatMap(([malzemeId, miktar]) => {
    const enBuyuk = olcu.get(malzemeId);
    if (enBuyuk === undefined || miktar <= OLAGANDISI_KAT * binde(enBuyuk) || miktar <= (eski.get(malzemeId) ?? 0n)) return [];
    return [{ malzemeId, miktar: bindenMetin(miktar), enBuyuk }];
  });
}
// Onay görülen miktarladır: satır sonradan büyütülürse yeniden sorulur.
export const miktarOnaylandi = (sorulan: readonly OlagandisiSatir[], onay: readonly MiktarOnayi[]): boolean =>
  sorulan.every((s) => onay.some((o) => Number(o.malzemeId) === s.malzemeId && binde(s.miktar) <= binde(o.miktar)));
