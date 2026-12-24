// PFMEA eylem önceliği (3848-2): sunucu kaydı hesaplar, form aynı kuralla girilen puanın önceliğini anında gösterir.
export type PfmeaOnceligi = 'yuksek' | 'orta' | 'dusuk';
export const PFMEA_ONCELIGI_ADI: Readonly<Record<PfmeaOnceligi, string>> = { yuksek: 'Yüksek', orta: 'Orta', dusuk: 'Düşük' };
export const AKSIYON_DURUMU_ADI = { acik: 'Açık', tamam: 'Tamamlandı', iptal: 'İptal' } as const;
export const IS_OGESI_TURU = { insan: 'İnsan', makine: 'Makine', malzeme: 'Malzeme', ortam: 'Ortam', metot: 'Metot', olcum: 'Ölçüm' } as const;
export interface ApKurali { siddet: readonly [number, number]; olasilik: readonly [number, number]; tespit: readonly [number, number]; oncelik: PfmeaOnceligi }

// S, O ve D'nin üçü de girilmişse kurallar sırayla denenir, aralıklara uyan ilk kural önceliği verir. Puan eksikse ya da kural
// uymazsa null: öncelik uydurulmaz. Yöneticinin ayar tablosu boşsa varsayılan tablo geçerlidir (3923 a).
export function eylemOnceligi(kurallar: readonly ApKurali[], s: number | null, o: number | null, d: number | null): PfmeaOnceligi | null {
  if (s === null || o === null || d === null) return null;
  const icinde = (a: readonly [number, number], x: number) => a[0] <= x && x <= a[1];
  return kurallar.find((k) => icinde(k.siddet, s) && icinde(k.olasilik, o) && icinde(k.tespit, d))?.oncelik ?? null;
}

// AIAG-VDA FMEA El Kitabı (1. baskı 2019) AP tablosunun varsayılanı (3923 a). Kaynak: el kitabı açılmadı; değerler Relyence
// "FMEA AP" yardım sayfasındaki tabloyla karşılaştırıldı. Kurum lisanslı kopyasıyla denetler; farklıysa yönetici ayar tablosunu yazar.
// Satır: şiddet bandı, olasılık bandı; harfler tespit bantları 7-10, 5-6, 2-4, 1 sırasıyla (Y yüksek, O orta, D düşük).
const S_BANT = [[9, 10], [7, 8], [4, 6], [2, 3], [1, 1]] as const;
const O_BANT = [[8, 10], [6, 7], [4, 5], [2, 3], [1, 1]] as const;
const D_BANT = [[7, 10], [5, 6], [2, 4], [1, 1]] as const;
const AP_IZGARASI = [
  ['YYYY', 'YYYY', 'YYYO', 'YODD', 'DDDD'],
  ['YYYY', 'YYYO', 'YOOO', 'OODD', 'DDDD'],
  ['YYOO', 'OOOD', 'ODDD', 'DDDD', 'DDDD'],
  ['OODD', 'DDDD', 'DDDD', 'DDDD', 'DDDD'],
  ['DDDD', 'DDDD', 'DDDD', 'DDDD', 'DDDD'],
] as const;
const HARF: Record<string, PfmeaOnceligi> = { Y: 'yuksek', O: 'orta', D: 'dusuk' };

export const VARSAYILAN_AP_KURALLARI: readonly ApKurali[] = S_BANT.flatMap((s, i) => O_BANT.flatMap((o, j) => D_BANT.map((d, k) => ({
  siddet: s, olasilik: o, tespit: d, oncelik: HARF[AP_IZGARASI[i]![j]![k]!]!,
}))));
