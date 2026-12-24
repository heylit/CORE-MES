// 4016: zod taşımayan sabitler; istemci değer olarak buradan alır.
import type { KayitTuru } from '../kayit-aramasi.ts';

export const SABLON_DURUMLARI = ['taslak', 'yayinda', 'arsiv'] as const;
export const SAYFA_YONLERI = ['dikey', 'yatay'] as const;
export const KAYIT_DURUMLARI = ['taslak', 'onay-bekliyor', 'geri-gonderildi', 'onaylandi'] as const;

export const OGE_TURLERI = [
  'alan', 'bagli-alan', 'kontrol-maddeleri', 'puan-tablosu', 'tablo', 'faaliyet-tablosu', 'sabit-metin', 'ek', 'bolum-basligi', 'imza-kutulari', 'izgara',
] as const;
// 4102: kâğıt başlığındaki gizlilik derecesi (şirket formlarında görülen değerler); boşsa başlıkta satır çıkmaz.
export const GIZLILIK_DERECELERI = ['tasnif-disi', 'hizmete-ozel', 'sirket-ozel'] as const;
export const KAGIT_BOYLARI = ['A4', 'A3'] as const;
export const IZGARA_ROLLERI = ['baslik', 'metin', 'doldur', 'bos'] as const;
export const ALAN_TIPLERI = ['metin', 'cok-satir', 'sayi', 'tarih', 'saat', 'secim', 'coklu', 'evet-hayir'] as const;
// Bağlı alan başka modülün kaydını seçer; kayıtta kimlik ve o anki görünen adın kopyası tutulur.
export const BAGLI_KAYNAKLAR = ['kisi', 'firma', 'is-emri', 'malzeme', 'istasyon', 'olcu-aleti'] as const;
export type BagliKaynak = (typeof BAGLI_KAYNAKLAR)[number];
// Bağlı alanın kaynağı genel aramanın (Ctrl K) kayıt türüdür: seçim o türde arar, kayda bağlı açılan form aynı türdeki alanı doldurur.
export const BAGLI_TUR: Record<BagliKaynak, KayitTuru> = {
  kisi: 'kisi', firma: 'firma', 'is-emri': 'emir', malzeme: 'malzeme', istasyon: 'istasyon', 'olcu-aleti': 'olcuAleti',
};
export const MADDE_CEVAPLARI = ['uygun', 'uygun-degil', 'ud'] as const;
// Tablo sütununun türü; `olculen` sütunu olan tabloda sonuç sunucuda nominal ve toleranstan hesaplanır.
export const SUTUN_TURLERI = ['metin', 'sayi', 'tarih', 'nominal', 'alt-tolerans', 'ust-tolerans', 'olculen'] as const;

// Sayı alanının hesabı.
export const HESAP_ISLEMLERI = ['topla', 'ortalama', 'cikar', 'carp', 'bol', 'yuzde'] as const;
export const HESAP_KAYNAGI_EN_COK = 20;

// İnsan kaynakları bölümündeki form her zaman kişisel bilgilidir: açılan, taşınan ve orada eskiden duran. Bölümden çıkan formda işaret kalır.
const KISISEL_BOLUMLER = new Set(['İKY', 'IKY', 'İK', 'IK']);
export const kisiselBolumMu = (bolumKodu: string): boolean => KISISEL_BOLUMLER.has(bolumKodu);

// Doldurulan forma eklenen dosya: türü sunucu içerikten bulur.
export const FORM_EKI_TURLERI = ['png', 'jpeg', 'webp', 'pdf'] as const;
export const FORM_EKI_AZAMI_BAYT = 10 * 1024 * 1024;

export const OGE_EN_COK = 200;
export const MADDE_EN_COK = 60;
export const SECENEK_EN_COK = 20;
export const SUTUN_EN_COK = 20;
export const IZGARA_SATIR_EN_COK = 200;
export const IZGARA_SUTUN_EN_COK = 40;
// Öğe yazılarının sınırı: sözleşme reddeder, form kurma ekranı aynı sayıyla neyin alınmadığını yazar.
export const OGE_YAZI_SINIRI = {
  baslik: 120, ipucu: 200, birim: 12, secenek: 60, madde: 200, olcut: 120, olcutSayisi: 30, sutun: 80, hucre: 300, basiliSatir: 100, metin: 4000, rol: 40, rolSayisi: 6,
} as const;
