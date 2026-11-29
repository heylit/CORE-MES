// PFMEA eylem önceliği (3848-2): sunucu kaydı hesaplar, form aynı kuralla girilen puanın önceliğini anında gösterir.
export type PfmeaOnceligi = 'yuksek' | 'orta' | 'dusuk';
export interface ApKurali { siddet: readonly [number, number]; olasilik: readonly [number, number]; tespit: readonly [number, number]; oncelik: PfmeaOnceligi }

// S, O ve D'nin üçü de girilmişse kurallar sırayla denenir, aralıklara uyan ilk kural önceliği verir. Puan eksikse ya da kural
// uymazsa null: öncelik uydurulmaz (AIAG-VDA tablosu sistemde yok, yönetici ayarlar).
export function eylemOnceligi(kurallar: readonly ApKurali[], s: number | null, o: number | null, d: number | null): PfmeaOnceligi | null {
  if (s === null || o === null || d === null) return null;
  const icinde = (a: readonly [number, number], x: number) => a[0] <= x && x <= a[1];
  return kurallar.find((k) => icinde(k.siddet, s) && icinde(k.olasilik, o) && icinde(k.tespit, d))?.oncelik ?? null;
}
