// Belge e-postası (4425) sabitleri; zod taşımaz, istemci değer olarak ithal eder.

// 4516 a: satış teklifi de aynı pencereyle müşteriye gider (satış teklif formu; kırmızı çizgi CLAUDE.md).
export const BELGE_TURLERI = ['teklif-talebi', 'siparis-emri', 'satis-teklifi'] as const;
export type BelgeTuru = (typeof BELGE_TURLERI)[number];
/** Satın alma belgeleri (tedarikçiye giden); satış teklifi kendi penceresindedir. */
export type SatinAlmaEpostaTuru = Exclude<BelgeTuru, 'satis-teklifi'>;
export const BELGE_TURU_ADLARI: Record<BelgeTuru, string> = { 'teklif-talebi': 'Teklif talebi', 'siparis-emri': 'Sipariş emri', 'satis-teklifi': 'Satış teklifi' };
export const BELGE_PDF_ADLARI: Record<BelgeTuru, string> = { 'teklif-talebi': 'Teklif Talep Formu', 'siparis-emri': 'Satınalma Sipariş Emri', 'satis-teklifi': 'Teklif Formu' };

// Şablon yer tutucuları ekranda yazıldığı gibidir; bilinmeyen yer tutucu olduğu gibi kalır.
export const BELGE_YER_TUTUCULARI = ['{RFQ no}', '{sipariş no}', '{tedarikçi}', '{son gün}', '{teklif no}', '{müşteri}', '{geçerlilik}', '{gönderen}', '{kurum}'] as const;
export type BelgeYerTutucusu = (typeof BELGE_YER_TUTUCULARI)[number];
// Ayar ekranı her şablonda yalnız o belgenin doldurduğu alanları önerir.
export const BELGE_TURU_YER_TUTUCULARI: Record<BelgeTuru, readonly BelgeYerTutucusu[]> = {
  'teklif-talebi': ['{RFQ no}', '{tedarikçi}', '{son gün}', '{gönderen}', '{kurum}'],
  'siparis-emri': ['{sipariş no}', '{tedarikçi}', '{gönderen}', '{kurum}'],
  'satis-teklifi': ['{teklif no}', '{müşteri}', '{geçerlilik}', '{gönderen}', '{kurum}'],
};
export type BelgeDegerleri = Partial<Record<BelgeYerTutucusu, string | null>>;
export const belgeSablonuDoldur = (kalip: string, d: BelgeDegerleri): string =>
  kalip.replace(/\{[^{}\n]{1,30}\}/g, (yt) => ((BELGE_YER_TUTUCULARI as readonly string[]).includes(yt) ? d[yt as BelgeYerTutucusu] ?? '' : yt));

export const BELGE_KONU_EN_UZUN = 200;
export const BELGE_METIN_EN_UZUN = 5000;
export const BELGE_GONDERIM_METIN_EN_UZUN = 10000;
export const BELGE_CC_EN_COK = 10;
export const BELGE_PAROLA_EN_UZUN = 256;
// Bir gönderimin bütün eklerinin toplamı (belge PDF'i dahil).
export const BELGE_EK_TOPLAM_EN_COK = 20 * 1024 * 1024;
export const BELGE_EK_EN_COK = 20;

export const BELGE_EK_KAYNAKLARI = ['belge', 'sablon', 'talep', 'yuklenen'] as const;
export type BelgeEkKaynagi = (typeof BELGE_EK_KAYNAKLARI)[number];
export const BELGE_GONDERIM_DURUMLARI = ['bekliyor', 'gonderildi', 'gonderilemedi'] as const;
export const POSTA_HESAP_SONUCLARI = ['gonderildi', 'gonderilemedi'] as const;

// 4441 (referans 2b): Sipariş Emri'nin arkasına eklenen şartname PDF'inin sınırları. Şartname Sipariş Emri PDF'iyle tek ek olarak
// e-postaya gider: ek toplamının yarısıyla sınırlı ki sipariş sayfası ve diğer ekler sığsın (yoksa her Sipariş Emri e-postası düşer).
export const SARTNAME_EKI_AZAMI_BAYT = BELGE_EK_TOPLAM_EN_COK / 2;
export const SARTNAME_EKI_AZAMI_SAYFA = 40;
// 4581: Formlar'daki şartname metninin üst sınırı (karakter; beş sayfalık şartname ~16 000).
export const SARTNAME_METNI_EN_COK = 40000;
