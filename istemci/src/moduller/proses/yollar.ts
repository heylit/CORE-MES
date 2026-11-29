// Proses ikinci menüsünün adresleri (3923); paylasilan/sayfalar/proses.ts ile aynı.
export const PANO_YOLU = '/proses';
export const PARCA_DOSYASI_YOLU = '/proses/parca';
export const PFMEA_YOLU = '/proses/pfmea';

// Seçili parça adreste durur (?malzemeNo=): yenileme ve başka modülden gelen bağlantı aynı parçayı açar.
export const adrestekiParca = (deger: string | null): number | null => {
  const n = Number(deger);
  return Number.isInteger(n) && n > 0 ? n : null;
};
