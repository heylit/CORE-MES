import type { IsEmri } from '#paylasilan/sozlesme/uretim-emirleri.ts';

// 5765: alt parçalı emirde iş emirleri parçasının altında, parçanın kendi operasyon numarasıyla gösterilir. İş numarası (SmartES, etiket, terminal) değişmez.
type Is = Pick<IsEmri, 'opNo' | 'sira' | 'tur' | 'dal' | 'durum'>;
export interface ParcaGrubu<T extends Is = IsEmri> {
  // null: emrin kendi mamulü.
  dal: string | null;
  malzeme: NonNullable<IsEmri['dal']>['malzeme'] | null;
  isler: T[];
}

// Alt parçası olmayan emirde null; ekran bugünkü düz listeyi çizer. Gruplar ve işler iş sırasındadır.
export function parcaGruplari<T extends Is>(isler: readonly T[]): ParcaGrubu<T>[] | null {
  if (!isler.some((i) => i.dal != null)) return null;
  const sirali = [...isler].sort((a, b) => a.sira - b.sira);
  const gruplar = new Map<string, ParcaGrubu<T>>();
  // Elle eklenen adımın parçası kayıtta yoktur: önündeki adımın, başta ise ilk adımın parçasındadır (SmartES'e giden bilgi de böyledir).
  let onceki = sirali.find((i) => i.tur === 'rota')?.dal ?? null;
  for (const i of sirali) {
    if (i.dal != null || i.tur === 'rota') onceki = i.dal ?? null;
    const anahtar = onceki?.ad ?? '';
    const g = gruplar.get(anahtar) ?? { dal: onceki?.ad ?? null, malzeme: onceki?.malzeme ?? null, isler: [] };
    g.isler.push(i);
    gruplar.set(anahtar, g);
  }
  return [...gruplar.values()];
}

export type ParcaDurumu = 'bekliyor' | 'calisiyor' | 'tamam' | 'iptal';
// Parçanın durumu işlerinden okunur; iptal edilen iş sayılmaz.
export function parcaOzeti(isler: readonly Pick<Is, 'durum'>[]): { durum: ParcaDurumu; biten: number; toplam: number } {
  const gecerli = isler.filter((i) => i.durum !== 'iptal');
  const biten = gecerli.filter((i) => i.durum === 'tamam').length;
  const durum = gecerli.length === 0 ? 'iptal' : biten === gecerli.length ? 'tamam' : gecerli.some((i) => i.durum !== 'bekliyor') ? 'calisiyor' : 'bekliyor';
  return { durum, biten, toplam: gecerli.length };
}

// Alt parça işleri emir içinde 1010'dan numaralanır (ADR 0022).
const ALT_PARCA_ISI = 1000;
type AdliIs = { opNo: number; dal?: { ad: string; kaynakOpNo: number | null } | null | undefined };
// Kişinin okuduğu ad: alt parçada dal ve rotadaki numara (aynı OP birkaç parçada olur). Parçası bilinmeyen alt parça işinde numara OP değil iş numarasıdır;
// alt parçaya elle eklenen işin rotada numarası yoktur, parçası ve iş numarası yazılır: "K1 iş 1015".
export const kisaIsAdi = (i: AdliIs): string => (i.dal?.kaynakOpNo != null ? `${i.dal.ad} OP ${String(i.dal.kaynakOpNo)}`
  : `${i.dal == null ? '' : `${i.dal.ad} `}${i.opNo > ALT_PARCA_ISI ? 'iş' : 'OP'} ${String(i.opNo)}`);
// Uzun ad iş numarasını da yazar: "K1 OP 20 Tornalama (iş 1020)".
export const isAdi = (i: AdliIs, ad = ''): string => `${kisaIsAdi(i)}${ad === '' ? '' : ` ${ad}`}${i.dal?.kaynakOpNo == null ? '' : ` (iş ${String(i.opNo)})`}`;
