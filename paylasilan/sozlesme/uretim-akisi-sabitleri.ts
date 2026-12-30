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
// 4276-3: ekranın yazdığı adlar; sütun süzgeci sunucuda aynı adla eşleşir (tek eşleme, Risk k7).
export const URETIM_AKISI_SONUC_ADLARI: Readonly<Record<UretimAkisiSonucu, string>> = {
  yazildi: 'Yazıldı', reddedildi: 'Reddedildi', eslenemedi: 'Eşlenemedi', bekliyor: 'Bekliyor', engel_asildi: 'Engel aşıldı', geri_alindi: 'Geri alındı',
};

export const URETIM_AKISI_KAYNAKLARI = ['terminal', 'elle', 'smartes'] as const;
export type UretimAkisiKaynagi = (typeof URETIM_AKISI_KAYNAKLARI)[number];
export const URETIM_AKISI_KAYNAK_ADLARI: Readonly<Record<UretimAkisiKaynagi, string>> = { terminal: 'Terminal', elle: 'Elle', smartes: 'SmartES' };

// 4219 D4: sahiplik reddi; makinede üretimi kim giriyorsa ("sahip") öteki kaynaktan gelen komut reddedilmiştir.
export const URETIM_AKISI_SAHIPLERI = ['smartes', 'terminal'] as const;
export type UretimAkisiSahibi = (typeof URETIM_AKISI_SAHIPLERI)[number];
export const URETIM_AKISI_SAHIP_ADLARI: Readonly<Record<UretimAkisiSahibi, string>> = { smartes: 'SmartES', terminal: 'Terminal' };

// Zaman penceresi: son 24 saat, son 7 gün, son 30 gün, bütün kayıtlar (4276) ya da tesis günüyle seçilen aralık (bas..bit, iki uç dahil).
export const URETIM_AKISI_ARALIKLARI = ['24s', '7g', '30g', 'tumu', 'ozel'] as const;
export type UretimAkisiAraligi = (typeof URETIM_AKISI_ARALIKLARI)[number];
export type UretimAkisiSaatliAraligi = Exclude<UretimAkisiAraligi, 'tumu' | 'ozel'>;
export const URETIM_AKISI_ARALIK_SAATI: Readonly<Record<UretimAkisiSaatliAraligi, number>> = { '24s': 24, '7g': 7 * 24, '30g': 30 * 24 };

// 5425: satırdaki sürenin ne ölçtüğü. calisma: başlangıçtan bitişe takvim süresi (duraklama düşülmez); ayar: hazırlıkta duruş düşülmüş
// ayar; duraklama ve bekletme: "Devam" satırında biten aralık. Operasyonun net süresi satırdan toplanmaz, /akis/emirler/:id verir.
export const URETIM_AKISI_SURE_TURLERI = ['calisma', 'ayar', 'duraklama', 'bekletme', 'katilim'] as const;
export type UretimAkisiSureTuru = (typeof URETIM_AKISI_SURE_TURLERI)[number];

export const URETIM_AKISI_ARAMA_SINIRI = 100;
// 4276 (Risk k3, k4, k8): kaynaklar en yeniden geriye parti parti okunur; eşleşen satır sayısı SAYIM_SINIRI'nda kesilir (cevap
// `toplamSinirli`), istek başına kaynak başına en çok KAYNAK_BUTCESI satır ve SURE_BUTCESI ms okunur (aşılırsa okunan kadarı, `toplamSinirli`).
export const URETIM_AKISI_PARTI = 2000;
export const URETIM_AKISI_SAYIM_SINIRI = 10_000;
export const URETIM_AKISI_KAYNAK_BUTCESI = 100_000;
export const URETIM_AKISI_SURE_BUTCESI_MS = 15_000;
// 4276-3 (Risk k5): CSV bütün eşleşen satırları verir; bundan çoğunda 413 ve "daraltın".
export const URETIM_AKISI_CSV_SINIRI = 50_000;
// 4276-3: sunucuda süzülen sütunlar (başlık menüsündeki "Bu sütunda süz"); öteki sütunlar süzülmez.
export const URETIM_AKISI_SUZULEN_SUTUNLAR = ['emir', 'parca', 'adim', 'islem', 'asama', 'durum', 'kaynak', 'makine', 'istasyon', 'ureten', 'neden'] as const;
export type UretimAkisiSuzulenSutun = (typeof URETIM_AKISI_SUZULEN_SUTUNLAR)[number];
export const URETIM_AKISI_SAYFA_BOYU = 50;
// 5658: sunucuda sıralanan sütunlar. Verilmezse en yeni kayıt üsttedir; sıralama okunan (sayım sınırındaki) kayıtların hepsinedir.
export const URETIM_AKISI_SIRALANAN_SUTUNLAR = ['zaman', 'emir', 'parca', 'adim', 'islem', 'saglam', 'hurda', 'sure', 'makine', 'istasyon', 'ureten', 'durum', 'asama', 'kaynak'] as const;
export type UretimAkisiSiralananSutun = (typeof URETIM_AKISI_SIRALANAN_SUTUNLAR)[number];

// 4248 G5 (4218 ek 1 A2): Giren/Nereden/Çıkan/Nereye hücresinde gösterilen yerin türü; fason dış firmadır, ötekiler iç konum.
export const URETIM_AKISI_YER_TURLERI = ['istasyon', 'depo', 'ara_alan', 'kabul', 'fason', 'diger'] as const;
export type UretimAkisiYerTuru = (typeof URETIM_AKISI_YER_TURLERI)[number];
// Hücreden onaylanan hareketin hali: istek açıldı, teslim yolda, teslim alındı (fason gidişi gönderildiği an alınmış sayılır).
export const URETIM_AKISI_YER_ISLEMLERI = ['istek', 'teslim', 'fason'] as const;
export const URETIM_AKISI_YER_DURUMLARI = ['istendi', 'yolda', 'alindi'] as const;
export const URETIM_AKISI_YER_YONLERI = ['nereden', 'nereye'] as const;
export type UretimAkisiYerYonu = (typeof URETIM_AKISI_YER_YONLERI)[number];

// 4500: Malzeme/Stok satırının akıştan düzeltilmesi. hareket: stok hareketi (alınmış teslimin taşıması dahil); teslim: yoldaki teslim.
// 4500 D2: emre bağlı olmayan üretim yeri satırının Emir sütunundaki adı (süzgeç de bu metinle arar).
export const URETIM_AKISI_EMIRSIZ = 'Emirsiz';
export const URETIM_AKISI_STOK_DUZELTME_TURLERI = ['hareket', 'teslim'] as const;
export type UretimAkisiStokDuzeltmeTuru = (typeof URETIM_AKISI_STOK_DUZELTME_TURLERI)[number];
export const URETIM_AKISI_STOK_EYLEMLERI = ['nereye', 'nereden', 'miktar', 'geri_al', 'geri_cek'] as const;
export type UretimAkisiStokEylemi = (typeof URETIM_AKISI_STOK_EYLEMLERI)[number];
