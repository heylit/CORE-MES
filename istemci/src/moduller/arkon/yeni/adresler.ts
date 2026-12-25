// Sayfa adresleri ekran parçası yüklemez: parçaların içinden (ör. Hazırlık tablosu) ithal edilir. sayfalar.ts parçaları tembel
// yüklediğinden oradan ithal eden parça döngüye girer ve tembel ekran tanımsız çözülür (4487).
export const KOK = '/arkon';

// Ayrı sayfanın adresi TMI'deki kendi menü satırıdır (Üretim Terminali, Kuyruk).
const AYRI_ADRES: Readonly<Partial<Record<string, string>>> = { operator: '/uretim-terminali', kuyruk: '/kuyruk' };
// Sekmeye dönen eski sayfanın adresi: sekmeli sayfa ve `bolum` (merkez/Merkezler.tsx BOLUM). Eski adresler de buraya yönlenir
// (arkon/rotalar.tsx TASINAN_ADRESLER).
export const SEKMEDEKI_SAYFA: Readonly<Partial<Record<string, string>>> = {
  pano: `${KOK}/uretim?bolum=tablo`, planlama: `${KOK}/uretim?bolum=kuyruk`, anomali: `${KOK}/raporlar?bolum=sapmalar`,
  // Arıza ve bakım kayıtları Tablo'dadır; bağlantı makine satırlarını bakım sütunlarıyla açar.
  bakim: `${KOK}/uretim?bolum=tablo&satirlar=makine&sutunlar=bakim`,
  // Hazırlık listesi Tablo'nun Hazırlık sütunlarıdır; kimlikli adres iş paketinin sayfasıdır (4714).
  hazirlik: `${KOK}/uretim?bolum=tablo&sutunlar=hazirlik`,
};
// Üretim'den kalkan sekmelerin (4714) yer imleri: `bolum` değeri -> yeni yeri.
export const TASINAN_BOLUMLER: Readonly<Partial<Record<string, string>>> = {
  hedef: `${KOK}/raporlar?bolum=hedef`, sapmalar: `${KOK}/raporlar?bolum=sapmalar`, bakim: `${KOK}/uretim?bolum=tablo&satirlar=makine&sutunlar=bakim`,
};
export const sayfaAdresi = (sayfa: string, kimlik?: string | null): string =>
  (!kimlik && (AYRI_ADRES[sayfa] ?? SEKMEDEKI_SAYFA[sayfa])) || `${KOK}/${encodeURIComponent(sayfa)}${kimlik ? `/${encodeURIComponent(kimlik)}` : ''}`;
// Eski adres yeni yerine gider; sorgu korunur, yeni yerin parametreleri üstündür.
export function adreseTasi(hedef: string, arama: string): { pathname: string; search: string } {
  const [pathname, s] = hedef.split('?') as [string, string?];
  const sorgu = new URLSearchParams(arama);
  for (const [a, d] of new URLSearchParams(s)) sorgu.set(a, d);
  return { pathname, search: sorgu.toString() };
}
