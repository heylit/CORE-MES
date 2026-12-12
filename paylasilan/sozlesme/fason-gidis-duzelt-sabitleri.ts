// 4410: gidiş düzeltmesi fason gidişini yazma ve stok geri alma yetkisini birlikte ister; pasif menü öğesi eksik olanı söyler (Üretim akışı
// ve Dış operasyonlar aynı metni gösterir). Pencere Üretim emirleri sayfasındadır; Dış operasyonlar (satın alma, aynı kat) oraya adresle gelir.
// Zod taşımaz: istemci değer olarak ithal eder.
export const fasonGidisDuzeltYetkisi = (fason: boolean, geriAl: boolean): string | null =>
  (!fason ? 'Fason gidişini düzeltmek için "Fason gidiş ve dönüş" yetkisi gerekir.'
    : !geriAl ? 'Parçayı geri taşımak için "Stok hareketini geri al" yetkisi gerekir.' : null);
export const FASON_GIDIS_DUZELT_PARAMETRESI = 'gidisDuzelt';
export const fasonGidisDuzeltAdresi = (x: { uretimEmriId: number; isEmriId: number; emirNo: string }): string =>
  `/uretim-emirleri?${new URLSearchParams({ gorunum: 'akis', ara: x.emirNo, [FASON_GIDIS_DUZELT_PARAMETRESI]: `${String(x.uretimEmriId)}-${String(x.isEmriId)}` }).toString()}`;
