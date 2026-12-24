// Proses ikinci menüsünün adresleri (3923); paylasilan/sayfalar/proses.ts ile aynı.
export const PANO_YOLU = '/proses';
export const PARCA_DOSYASI_YOLU = '/proses/parca';
export const PFMEA_YOLU = '/proses/pfmea';
// Yayınlanmış PFMEA revizyonunun yazdırılabilir görünümü (3923-4); ikinci menüde PFMEA maddesi etkin kalır.
export const PFMEA_YAZDIR_YOLU = '/proses/pfmea/yazdir';
// Kontrol planı (4181 b): PFMEA sırasıyla; kayıt Kalite Merkezi'nde.
export const KONTROL_PLANI_YOLU = '/proses/kontrol-plani';
export const NC_YOLU = '/proses/nc';
export const ON_ROTA_YOLU = '/proses/on-rota';
// Özellikten operasyon önerisinin kural tablosu (4406, CAPP K2).
export const OPERASYON_KURALLARI_YOLU = '/proses/tanimlar';
export const KESME_DEGERLERI_YOLU = '/proses/tanimlar/kesme-degerleri';
export const SARTNAMELER_YOLU = '/proses/tanimlar/sartnameler';
// Parça SOP'si (3957): operasyonlar ve talimatları; malzeme kartının Üretim sekmesinden de açılır.
export const SOP_YOLU = '/proses/sop';

// Seçili parça adreste durur (?malzemeNo=): yenileme ve başka modülden gelen bağlantı aynı parçayı açar.
export const adrestekiParca = (deger: string | null): number | null => {
  const n = Number(deger);
  return Number.isInteger(n) && n > 0 ? n : null;
};

export const ncAdresi = (no: number, rev: string | null): string =>
  `${NC_YOLU}?${new URLSearchParams({ malzemeNo: String(no), ...(rev === null ? {} : { rev }) }).toString()}`;
