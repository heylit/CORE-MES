// 4218 dilim 1: Üretim akışı listesinin zod'suz sabitleri (istemci değer olarak ithal eder).

export const URETIM_AKISI_ASAMALARI = ['emir', 'hazirlik', 'gonderim', 'malzeme', 'uretim', 'kalite', 'fason', 'stok', 'kapanis'] as const;
export type UretimAkisiAsamasi = (typeof URETIM_AKISI_ASAMALARI)[number];
export const URETIM_AKISI_ASAMA_ADLARI: Readonly<Record<UretimAkisiAsamasi, string>> = {
  emir: 'Emir', hazirlik: 'Hazırlık', gonderim: 'Gönderim', malzeme: 'Malzeme', uretim: 'Üretim', kalite: 'Kalite', fason: 'Fason', stok: 'Stok', kapanis: 'Kapanış',
};

// Engel aşıldı (4213 izi) ve eşlenemedi/bekliyor (Arkon yansıması) sonraki dilimlerde dolar; sözleşme bugünden taşır.
export const URETIM_AKISI_SONUCLARI = ['yazildi', 'reddedildi', 'eslenemedi', 'bekliyor', 'engel_asildi', 'geri_alindi'] as const;
export type UretimAkisiSonucu = (typeof URETIM_AKISI_SONUCLARI)[number];
// Sorunlu satır: kişinin bakması gereken (reddedildi, eşlenemedi).
export const SORUNLU_SONUCLAR: readonly UretimAkisiSonucu[] = ['reddedildi', 'eslenemedi'];

export const URETIM_AKISI_KAYNAKLARI = ['terminal', 'elle', 'smartes'] as const;
export type UretimAkisiKaynagi = (typeof URETIM_AKISI_KAYNAKLARI)[number];

// 4219 D4: sahiplik reddi; makinede üretimi kim giriyorsa ("sahip") öteki kaynaktan gelen komut reddedilmiştir.
export const URETIM_AKISI_SAHIPLERI = ['smartes', 'terminal'] as const;
export type UretimAkisiSahibi = (typeof URETIM_AKISI_SAHIPLERI)[number];

// Zaman penceresi: son 24 saat, son 7 gün, son 30 gün. Pencere listenin okuduğu satırı sınırlar.
export const URETIM_AKISI_ARALIKLARI = ['24s', '7g', '30g'] as const;
export type UretimAkisiAraligi = (typeof URETIM_AKISI_ARALIKLARI)[number];
export const URETIM_AKISI_ARALIK_SAATI: Readonly<Record<UretimAkisiAraligi, number>> = { '24s': 24, '7g': 7 * 24, '30g': 30 * 24 };

export const URETIM_AKISI_ARAMA_SINIRI = 100;
// Kaynak başına okunan en çok satır: pencere bundan çok satır taşırsa en yenileri listelenir, cevap `kesildi` der.
export const URETIM_AKISI_KAYNAK_SINIRI = 5000;
export const URETIM_AKISI_SAYFA_BOYU = 50;

// 4248 G5 (4218 ek 1 A2): Giren/Nereden/Çıkan/Nereye hücresinde gösterilen yerin türü; fason dış firmadır, ötekiler iç konum.
export const URETIM_AKISI_YER_TURLERI = ['istasyon', 'depo', 'ara_alan', 'kabul', 'fason', 'diger'] as const;
export type UretimAkisiYerTuru = (typeof URETIM_AKISI_YER_TURLERI)[number];
// Hücreden onaylanan hareketin hali: istek açıldı, teslim yolda, teslim alındı (fason gidişi gönderildiği an alınmış sayılır).
export const URETIM_AKISI_YER_ISLEMLERI = ['istek', 'teslim', 'fason'] as const;
export const URETIM_AKISI_YER_DURUMLARI = ['istendi', 'yolda', 'alindi'] as const;
export const URETIM_AKISI_YER_YONLERI = ['nereden', 'nereye'] as const;
export type UretimAkisiYerYonu = (typeof URETIM_AKISI_YER_YONLERI)[number];
