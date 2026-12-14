// Sayfa adresleri ekran parçası yüklemez: parçaların içinden (ör. Hazırlık tablosu) ithal edilir. sayfalar.ts parçaları tembel
// yüklediğinden oradan ithal eden parça döngüye girer ve tembel ekran tanımsız çözülür (4487).
export const KOK = '/arkon';

// Ayrı sayfanın adresi TMI'deki kendi menü satırıdır (Üretim Terminali, Kuyruk).
const AYRI_ADRES: Readonly<Partial<Record<string, string>>> = { operator: '/uretim-terminali', kuyruk: '/kuyruk' };
// Sekmeye dönen eski sayfanın adresi: sekmeli sayfa ve `bolum` (merkez/Merkezler.tsx BOLUM). Eski adresler de buraya yönlenir
// (arkon/rotalar.tsx TASINAN_ADRESLER).
export const SEKMEDEKI_SAYFA: Readonly<Partial<Record<string, string>>> = {
  pano: `${KOK}/uretim?bolum=pano`, planlama: `${KOK}/uretim?bolum=kuyruk`, anomali: `${KOK}/uretim?bolum=sapmalar`,
  bakim: `${KOK}/uretim?bolum=bakim`, kalite: `${KOK}/hazirlik?bolum=kalite`,
};
export const sayfaAdresi = (sayfa: string, kimlik?: string | null): string =>
  (!kimlik && (AYRI_ADRES[sayfa] ?? SEKMEDEKI_SAYFA[sayfa])) || `${KOK}/${encodeURIComponent(sayfa)}${kimlik ? `/${encodeURIComponent(kimlik)}` : ''}`;
