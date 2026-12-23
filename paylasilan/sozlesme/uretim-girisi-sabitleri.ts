// 4770: Üretim girişi tablosunun zod'suz sabitleri (istemci değer olarak ithal eder).
export const URETIM_GIRISI_SUZGECLERI = ['sorunlu', 'kalan', 'fason', 'smartes', 'hepsi'] as const;
export type UretimGirisiSuzgeci = (typeof URETIM_GIRISI_SUZGECLERI)[number];
// Sayılan toplamlar ve hücrede yazılanların hepsi. Fasonda sağlam dönen, hurda hasarlı dönendir; giden yalnız fasonda yazılır.
export const TOPLAM_TURLERI = ['saglam', 'hurda'] as const;
export type ToplamTuru = (typeof TOPLAM_TURLERI)[number];
export const HUCRE_TURLERI = ['giden', ...TOPLAM_TURLERI] as const;
export type HucreTuru = (typeof HUCRE_TURLERI)[number];
// D4: SmartES'in saydığı operasyonda yazılan fark SmartES'e sonra girilecek mi.
export const TELAFI_KIPLERI = ['gelecek', 'kalici'] as const;
export type TelafiKipi = (typeof TELAFI_KIPLERI)[number];
export const URETIM_GIRISI_ARAMA_SINIRI = 100;
export const URETIM_GIRISI_SORUNLARI = ['smartes-yazilamadi', 'smartes-bekliyor', 'smartes-gecmis', 'smartes-farki', 'gidis-eksik', 'eksik-girilmis', 'donus-eksik', 'fazla-girilmis', 'eksik-bitmis'] as const;
export type UretimGirisiSorunTuru = (typeof URETIM_GIRISI_SORUNLARI)[number];
export const URETIM_GIRISI_SORUN_ADLARI: Readonly<Record<UretimGirisiSorunTuru, string>> = {
  'smartes-yazilamadi': 'SmartES’ten yazılamadı', 'smartes-bekliyor': 'SmartES’te bekliyor', 'smartes-gecmis': 'SmartES geçmişi bitmedi', 'smartes-farki': 'SmartES farkı',
  'gidis-eksik': 'Gidiş eksik', 'eksik-girilmis': 'Eksik girilmiş', 'donus-eksik': 'Dönüş eksik', 'fazla-girilmis': 'Fazla girilmiş', 'eksik-bitmis': 'Eksik bitmiş',
};
