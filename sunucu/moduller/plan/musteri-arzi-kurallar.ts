// 5459, saf: müşterinin lotundaki malzeme yalnız onun işinin ihtiyacını karşılar. Önce o işlere düşülür, kalan ihtiyaç bizim stokla netlenir; hesap
// hangi işten başlarsa başlasın toplam eksik aynı çıkar.
export interface MusteriArziGirdisi {
  arzlar: readonly { malzemeId: number; firmaId: number; miktar: number }[];
  // Emir -> tek müşterisi; müşterisi olmayan ve iki müşterili emir yoktur.
  musteriler: ReadonlyMap<number, number>;
}
const toplami = (g: MusteriArziGirdisi | undefined, malzemeNo: number): number =>
  (g?.arzlar ?? []).reduce((t, x) => (x.malzemeId === malzemeNo ? t + Math.max(0, x.miktar) : t), 0);
export const musterinin = toplami;
// Satırlar verilen sırayla düşülür; satır sayısı ve sırası değişmez, tamamı karşılanan satırın miktarı 0 olur.
export function musteriPayiniDus<T extends { emirId: number; miktar: number }>(malzemeNo: number, satirlar: readonly T[], g: MusteriArziGirdisi | undefined): T[] {
  if (toplami(g, malzemeNo) === 0) return [...satirlar];
  const kalan = new Map<number, number>();
  for (const x of g!.arzlar) if (x.malzemeId === malzemeNo) kalan.set(x.firmaId, (kalan.get(x.firmaId) ?? 0) + Math.max(0, x.miktar));
  return satirlar.map((t) => {
    const firma = g!.musteriler.get(t.emirId);
    const pay = firma === undefined ? 0 : Math.min(kalan.get(firma) ?? 0, t.miktar);
    if (pay === 0) return t;
    kalan.set(firma!, kalan.get(firma!)! - pay);
    return { ...t, miktar: t.miktar - pay };
  });
}
// Kartın arzından müşterilerin payı; bizim kısım eksideyse müşterininkini azaltmaz.
export const bizimArz = (malzemeNo: number, toplam: number, g: MusteriArziGirdisi | undefined): number => toplam - toplami(g, malzemeNo);
