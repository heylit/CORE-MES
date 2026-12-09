// 4272 (karar 07.12 madde 1): operatör hazırlığı listesi istasyon türüne göredir; türde açık madde yoksa genel liste (tür null) kullanılır.
// Sunucu (işaret yazma denetimi) ve terminal aynı seçimi yapar; zod'suz durur ki istemci değer olarak ithal edebilsin.
export const OPERATOR_HAZIRLIK_TURLERI = ['cnc', 'depo', 'mark', 'boya', 'montaj', 'tesviye', 'kalite'] as const;
export type OperatorHazirlikTuru = (typeof OPERATOR_HAZIRLIK_TURLERI)[number];

export function operatorHazirlikListesi<T extends { acik: boolean; tur: string | null; sira: number; id: number }>(maddeler: readonly T[], tur: string | null): T[] {
  const acik = maddeler.filter((m) => m.acik);
  const turde = tur === null ? [] : acik.filter((m) => m.tur === tur);
  return (turde.length > 0 ? turde : acik.filter((m) => m.tur === null)).sort((a, b) => a.sira - b.sira || a.id - b.id);
}
