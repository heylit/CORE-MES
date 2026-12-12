// Ön rota sabitleri zod taşımaz: istemci değer olarak ithal eder.

// Operasyon tipi kataloğu torna ile frezeyi ayırmaz (ikisi de talaşlı imalat grubu); sayım bu sınıftan yapılır.
export const ON_ROTA_SINIFLARI = ['torna', 'freze', 'bes-eksen', 'taslama', 'capak', 'olcum', 'dis', 'diger'] as const;
export const ON_ROTA_SINIF_ADLARI: Readonly<Record<(typeof ON_ROTA_SINIFLARI)[number], string>> = {
  torna: 'Torna', freze: 'Freze', 'bes-eksen': '5 eksen', taslama: 'Taşlama', capak: 'Çapak alma', olcum: 'Ölçüm', dis: 'Dış operasyon', diger: 'Diğer',
};
export const ON_ROTA_APARATLARI = ['mevcut', 'yeni', 'gerekmez', 'bilinmiyor'] as const;
export const ON_ROTA_TAKIMLARI = ['mevcut', 'yeni', 'bilinmiyor'] as const;
export const ON_ROTA_OLCUM_ALETLERI = ['gerekli', 'gerekmez', 'bilinmiyor'] as const;
export const ON_ROTA_DURUMLARI = ['taslak', 'onayli', 'aktarildi'] as const;
// Ağaç ve eBOM başlıkları (3958-5 b): temin tipi, sertifika gereksinimi, dış işlem türü. Seviye ağaçtan hesaplanır.
export const ON_ROTA_TEMIN_TIPLERI = ['uretim', 'alim', 'fason'] as const;
export const ON_ROTA_SERTIFIKALARI = ['en10204-3.1', 'en10204-3.2', 'fai', 'ppap', 'rohs-reach'] as const;
// Ön rota formu ve operasyon önerisinin nedeni (4406) aynı adı yazar.
export const ON_ROTA_SERTIFIKA_ADLARI: Readonly<Record<(typeof ON_ROTA_SERTIFIKALARI)[number], string>> = {
  'en10204-3.1': 'EN 10204 3.1', 'en10204-3.2': 'EN 10204 3.2', fai: 'FAI (AS9102)', ppap: 'PPAP', 'rohs-reach': 'RoHS / REACH',
};
export const ON_ROTA_DIS_TURLERI = ['isil-islem', 'yuzey-kaplama', 'diger', 'gkk', 'kaynaginda-muayene'] as const;
// 4298: bu iki tür rotaya dış kontrol adımı olarak geçer (kaynaksız, süresiz, günlü; yalnız GKK ya da KYM tipinde).
export const ON_ROTA_KONTROL_DIS_TURLERI: readonly OnRotaDisTuru[] = ['gkk', 'kaynaginda-muayene'];
export const AZAMI_AGAC_SEVIYESI = 6;
export const AZAMI_ON_ROTA_OPERASYONU = 60;
export const AZAMI_OPERASYON_MAKINESI = 20;
// eBOM madde listesi (4187 a): bir parçanın resim notlarından çıkan satırlar.
export const AZAMI_ON_ROTA_MADDESI = 500;

export type OnRotaSinifi = (typeof ON_ROTA_SINIFLARI)[number];
export type OnRotaAparati = (typeof ON_ROTA_APARATLARI)[number];
export type OnRotaTakimi = (typeof ON_ROTA_TAKIMLARI)[number];
export type OnRotaOlcumAleti = (typeof ON_ROTA_OLCUM_ALETLERI)[number];
export type OnRotaDurumu = (typeof ON_ROTA_DURUMLARI)[number];
export type OnRotaTeminTipi = (typeof ON_ROTA_TEMIN_TIPLERI)[number];
export type OnRotaSertifikasi = (typeof ON_ROTA_SERTIFIKALARI)[number];
export type OnRotaDisTuru = (typeof ON_ROTA_DIS_TURLERI)[number];
