/* Elle bölünmüş iş (kart #1572): plan işi adetle parçalara böler, her parça kendi makinesinde ayrı iştir. Sunucu parça paketine
   `tmi.parca` (no, adet, toplam) yazar; bütün işin paketine `tmi.bolunmus` yazar ve o paket operatöre düşmez. */
export interface ParcaPaketi { tmi?: object | null }

const tmiAlani = (p: ParcaPaketi | null | undefined): Record<string, unknown> | null =>
  p && p.tmi && typeof p.tmi === 'object' ? (p.tmi as Record<string, unknown>) : null;

export function parcaEtiketi(p: ParcaPaketi | null | undefined): string | null {
  const parca = tmiAlani(p)?.['parca'] as { no?: unknown; adet?: unknown; toplam?: unknown } | undefined;
  if (!parca || typeof parca.no !== 'number' || typeof parca.adet !== 'number') return null;
  const lot = kontrolLotu(p);
  if (lot !== null) return `Lot ${lot.sira} / ${lot.toplam} · ${parca.adet} adet`;
  const toplam = typeof parca.toplam === 'number' ? `/${parca.toplam}` : '';
  return `Parça ${parca.no}${toplam} · ${parca.adet} adet`;
}

// Kalite operasyonunun kontrol lotu (5682): paketi parça gibidir, yeri ve sırası operasyonundur. Paketteki numara ekranda yazılmaz, sırası yazılır.
export function kontrolLotu(p: ParcaPaketi | null | undefined): { sira: number; toplam: number } | null {
  const lot = (tmiAlani(p)?.['parca'] as { lot?: { sira?: unknown; toplam?: unknown } } | undefined)?.lot;
  return typeof lot?.sira === 'number' && typeof lot.toplam === 'number' ? { sira: lot.sira, toplam: lot.toplam } : null;
}

export const bolunmusMu = (p: ParcaPaketi | null | undefined): boolean => tmiAlani(p)?.['bolunmus'] === true;
// Parça paketinin plandaki parça numarası; parça değilse ve kontrol lotunda null (3784: Hazırlık parçayı ayrı verir).
export function parcaNumarasi(p: ParcaPaketi | null | undefined): number | null {
  const no = (tmiAlani(p)?.['parca'] as { no?: unknown } | undefined)?.no;
  return typeof no === 'number' && kontrolLotu(p) === null ? no : null;
}
