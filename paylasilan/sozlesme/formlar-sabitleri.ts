// 4016: zod taşımayan sabitler; istemci değer olarak buradan alır.
export const SABLON_DURUMLARI = ['taslak', 'yayinda', 'arsiv'] as const;
export const SAYFA_YONLERI = ['dikey', 'yatay'] as const;
export const KAYIT_DURUMLARI = ['taslak', 'onay-bekliyor', 'geri-gonderildi', 'onaylandi'] as const;

export const OGE_TURLERI = ['alan', 'bagli-alan', 'kontrol-maddeleri', 'puan-tablosu', 'tablo', 'faaliyet-tablosu', 'sabit-metin', 'ek'] as const;
export const ALAN_TIPLERI = ['metin', 'cok-satir', 'sayi', 'tarih', 'saat', 'secim', 'coklu', 'evet-hayir'] as const;
// Bağlı alan başka modülün kaydını seçer; kayıtta kimlik ve o anki görünen adın kopyası tutulur.
export const BAGLI_KAYNAKLAR = ['kisi', 'firma', 'is-emri', 'malzeme', 'istasyon', 'olcu-aleti'] as const;
export const MADDE_CEVAPLARI = ['uygun', 'uygun-degil', 'ud'] as const;
// Tablo sütununun türü; `olculen` sütunu olan tabloda sonuç sunucuda nominal ve toleranstan hesaplanır.
export const SUTUN_TURLERI = ['metin', 'sayi', 'tarih', 'nominal', 'alt-tolerans', 'ust-tolerans', 'olculen'] as const;

