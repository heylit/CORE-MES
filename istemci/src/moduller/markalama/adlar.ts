import type { AlanGovdesi, BirimDurumu, MarkalananMalzeme, BirimOlayi, DurumKomutu, HurdaYazilmamaNedeni, KodTuru, SayacKapsami, YaziTipi, Yontem } from '#paylasilan/sozlesme/markalama.ts';
import type { RozetTonu } from '../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';

export const YONTEM_ADLARI: Readonly<Record<Yontem, string>> = {
  lazer: 'Lazer', nokta_vurus: 'Nokta vuruş', murekkep: 'Mürekkep / boya', elektrokimyasal: 'Elektrokimyasal', etiket: 'Etiket',
};
export const YAZI_TIPI_ADLARI: Readonly<Record<YaziTipi, string>> = {
  gotik: 'Gotik (tırnaksız)', iso_3098: 'ISO 3098 teknik yazı', tek_cizgi: 'Tek çizgi (gravür)', nokta_matris_5x7: 'Nokta matris 5x7', ocr_a: 'OCR-A', ocr_b: 'OCR-B', din_1451: 'DIN 1451',
};
export const KOD_TURU_ADLARI: Readonly<Record<KodTuru, string>> = { yok: 'Yalnız yazı', qr: 'QR', datamatrix: 'DataMatrix' };
export const KAPSAM_ADLARI: Readonly<Record<SayacKapsami, string>> = {
  malzeme: 'Malzeme boyunca', emir: 'Her emirde baştan', yil: 'Her yıl baştan',
};
export const DURUM_ADLARI: Readonly<Record<BirimDurumu, string>> = { saglam: 'Sağlam', red: 'Red', rework: 'Rework', hurda: 'Hurda' };
export const DURUM_TONLARI: Readonly<Record<BirimDurumu, RozetTonu>> = { saglam: 'tamam', red: 'uyari', rework: 'bilgi', hurda: 'hata' };
export const OLAY_ADLARI: Readonly<Record<BirimOlayi, string>> = {
  markalandi: 'Markalandı', hatali_markalama: 'Hatalı markalama', yeniden_yazildi: 'Yeniden yazıldı', dogrulandi: 'Doğrulandı', red: 'Red', rework: 'Rework\'e gönderildi',
  kabul: 'Kabul edildi', hurda: 'Hurdaya ayrıldı',
};
export const HURDA_YAZILMAMA_ADLARI: Readonly<Record<HurdaYazilmamaNedeni, string>> = {
  'emir-kapali': 'emir kapalı', dagitilmis: 'emir kollara bölünmüş', kol: 'emir bölünmüş emrin kolu', kilitli: 'operasyonlar bu yoldan yazılmaya kapalı',
  smartes: 'operasyonu SmartES sayıyor', yazilamiyor: 'parça sonraki işlemde kullanılmış ya da sevk edilmiş',
};
export const KOMUT_ADLARI: Readonly<Record<DurumKomutu, string>> = { red: 'Red', rework: 'Rework', kabul: 'Kabul', hurda: 'Hurda' };
export const KOMUT_SIMGELERI: Readonly<Record<DurumKomutu, SimgeAdi>> = { red: 'alert', rework: 'wrench', kabul: 'check', hurda: 'x' };

// Düğmeleri göstermek içindir; geçişin kararı sunucudadır (MRK-04).
export const GECERLI_KOMUTLAR: Readonly<Record<BirimDurumu, readonly DurumKomutu[]>> = {
  saglam: ['red', 'hurda'], red: ['rework', 'kabul', 'hurda'], rework: ['red', 'kabul', 'hurda'], hurda: [],
};

export const SABLON_ACIKLAMALARI: Readonly<Record<string, string>> = {
  '{PARCA}': 'Stok kodu', '{EMIR}': 'Emir no', '{YY}': 'Yıl (2 hane)', '{YYYY}': 'Yıl', '{WW}': 'Hafta', '{MM}': 'Ay', '{DD}': 'Gün', '{SEQ:5}': 'Sıra (5 hane)',
};

// Sözleşmedeki listeler zod taşıdığı için istemciye değer olarak girmez; adları tutan kayıtlar her değeri içerir (tip denetler).
const anahtarlari = <T extends string>(k: Readonly<Record<T, string>>): readonly T[] => Object.keys(k) as T[];
export const YONTEMLER = anahtarlari(YONTEM_ADLARI);
export const KOD_TURLERI = anahtarlari(KOD_TURU_ADLARI);
export const SAYAC_KAPSAMLARI = anahtarlari(KAPSAM_ADLARI);
export const YAZI_TIPLERI = anahtarlari(YAZI_TIPI_ADLARI);
export const BIRIM_DURUMLARI = anahtarlari(DURUM_ADLARI);
export const ICERIK_ADLARI: Readonly<Record<AlanGovdesi['icerik'], string>> = { seri: 'Seri no (birime özel)', sabit: 'Sabit metin' };
export const ICERIKLER = anahtarlari(ICERIK_ADLARI);
export const SABLON_PARCALARI = Object.keys(SABLON_ACIKLAMALARI);
// Sözleşmedeki AZAMI_ALAN ve ölçü sınırlarıyla aynı; sunucu ayrıca reddeder.
export const AZAMI_ALAN = 20;
export const AZAMI_YAZI_YUKSEKLIGI_MM = 100;
export const AZAMI_YAZI_DERINLIGI_MM = 10;

// 4527: markalanan malzemeler listesinin sevk ve dönem adları.
type SevkDurumu = MarkalananMalzeme['sevkler'][number]['durum'];
export const SEVK_DURUM_ADLARI: Readonly<Record<SevkDurumu, string>> = { havuzda: 'Sevke hazır', planlandi: 'Planlandı', yolda: 'Yolda', tamamlandi: 'Teslim edildi' };
export const SEVK_DURUM_TONLARI: Readonly<Record<SevkDurumu, RozetTonu>> = { havuzda: 'bilgi', planlandi: 'bilgi', yolda: 'uyari', tamamlandi: 'tamam' };
export const SEVK_SUZGEC_ADLARI = { hepsi: 'Hepsi', edilmedi: 'Sevk edilmedi', edildi: 'Sevk edildi' } as const;
export const DONEM_ADLARI = { 7: 'Son 7 gün', 30: 'Son 30 gün', 90: 'Son 90 gün', hepsi: 'Hepsi' } as const;
// Sözleşmedeki sıralarla aynıdır (istemci zod taşıyan sözleşmeden değer ithal etmez).
export const SEVK_SUZGECLERI = ['hepsi', 'edilmedi', 'edildi'] as const;
export const MARKALAMA_DONEMLERI = ['7', '30', '90', 'hepsi'] as const;
const SEVK_SIRASI: readonly SevkDurumu[] = ['havuzda', 'planlandi', 'yolda', 'tamamlandi'];
// Birden çok sevkte rozet en geride kalanın durumudur (biri teslim, öteki yoldaysa "yolda"); firma ve tarih son sevkindir.
export function sevkOzeti(sevkler: MarkalananMalzeme['sevkler']): { durum: SevkDurumu; sayi: number; firma: string | null; tarih: string } | null {
  const son = sevkler.at(-1);
  if (son === undefined) return null;
  const durum = sevkler.reduce<SevkDurumu>((d, s) => (SEVK_SIRASI.indexOf(s.durum) < SEVK_SIRASI.indexOf(d) ? s.durum : d), 'tamamlandi');
  return { durum, sayi: sevkler.length, firma: son.firmaAdi, tarih: son.tarih };
}
