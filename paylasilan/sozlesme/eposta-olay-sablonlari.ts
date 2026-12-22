import type { EpostaSeridi, EpostaSimgesi, EpostaTabloAlani } from './eposta-sabitleri.ts';

// Olaya özel e-posta metinleri (4686). Görünüm (logo, üst bant, alt bilgi) konunun şablonundan gelir; burada yalnız metin, tablo ve
// düğme vardır. 'is' alıcıdan işlem bekler, 'bilgi' yalnız haberdir.
export const EPOSTA_AKISLARI = {
  'satin-alma': ['Talep', 'Onay', 'Teklif', 'Karar', 'Sipariş', 'Mal kabul', 'GKK'],
} as const;
export type EpostaAkisi = keyof typeof EPOSTA_AKISLARI;

export interface EpostaOlaySablonu {
  // Aynı türün ayrı iş adımı (`tur#varyant`): alıcı, anahtar ve Onaylar satırı türündür, yalnız metin ayrılır.
  tur: string;
  varyant?: string;
  // E-postanın başlığı ve konu satırı.
  ad: string;
  sinif: 'is' | 'bilgi';
  simge: EpostaSimgesi;
  serit: EpostaSeridi;
  govde: string;
  tabloAlanlari: readonly EpostaTabloAlani[];
  // Satırın bu olaydaki adı (firma: Tedarikçi, son_tarih: İhtiyaç tarihi).
  alanAdlari?: Partial<Record<EpostaTabloAlani, string>>;
  dugmeYazisi: string;
  // Kaydın akıştaki yeri (0'dan); olumsuz sonuçta adım kırmızıdır.
  akis: readonly [EpostaAkisi, number] | null;
  olumsuz?: true;
}

const ONAY = 'satin-alma.talep-onay-bekliyor';
export const EPOSTA_OLAY_SABLONLARI: readonly EpostaOlaySablonu[] = [
  {
    tur: ONAY, varyant: 'talep', ad: 'Satın alma talebi açıldı, onay bekliyor', sinif: 'is', simge: 'cart', serit: 'turuncu', akis: ['satin-alma', 1],
    govde: 'Merhaba {alici_adi},\n\n{islem_yapan} bir satın alma talebi açtı. Sen onaylamadan satın alma teklif toplamaya başlamaz.',
    tabloAlanlari: ['kayit_no', 'bagli_kayit', 'son_tarih', 'oncelik', 'islem_yapan', 'miktar'],
    alanAdlari: { bagli_kayit: 'Üretim emri', son_tarih: 'İhtiyaç tarihi' }, dugmeYazisi: 'Talebi aç',
  },
  {
    tur: ONAY, varyant: 'teklif', ad: 'Tedarikçi teklifi alındı, onay bekliyor', sinif: 'is', simge: 'cart', serit: 'turuncu', akis: ['satin-alma', 3],
    govde: 'Merhaba {alici_adi},\n\nTedarikçi teklifleri toplandı ve satın alma seçimini yaptı. Sipariş verilebilmesi için seçimi onaylaman gerekiyor.\n\nFiyatlar ve karşılaştırma uygulamadadır.',
    tabloAlanlari: ['kayit_no', 'firma', 'bagli_kayit', 'son_tarih', 'oncelik', 'islem_yapan', 'miktar'],
    alanAdlari: { firma: 'Tedarikçi', bagli_kayit: 'Teklifler', son_tarih: 'İhtiyaç tarihi' }, dugmeYazisi: 'Teklifleri aç',
  },
  {
    tur: ONAY, varyant: 'siparis', ad: 'Satın alma siparişi onay bekliyor', sinif: 'is', simge: 'cart', serit: 'turuncu', akis: ['satin-alma', 4],
    govde: 'Merhaba {alici_adi},\n\nVerilecek sipariş onaylanan tekliften farklı. Bu yüzden yeniden onayın gerekiyor; farklar ve fiyatlar uygulamadadır.',
    tabloAlanlari: ['kayit_no', 'firma', 'son_tarih', 'oncelik', 'islem_yapan', 'miktar'],
    alanAdlari: { firma: 'Tedarikçi', son_tarih: 'İhtiyaç tarihi' }, dugmeYazisi: 'Farkları gör',
  },
  {
    tur: ONAY, varyant: 'siparis-degisikligi', ad: 'Sipariş değişikliği onay bekliyor', sinif: 'is', simge: 'cart', serit: 'turuncu', akis: ['satin-alma', 4],
    govde: 'Merhaba {alici_adi},\n\n{islem_yapan} verilmiş bir siparişi değiştirmek istiyor. Değişiklik sen onaylayınca geçerli olur; farklar ve fiyatlar uygulamadadır.',
    tabloAlanlari: ['kayit_no', 'bagli_kayit', 'firma', 'son_tarih', 'oncelik', 'islem_yapan', 'miktar'],
    alanAdlari: { bagli_kayit: 'Sipariş no', firma: 'Tedarikçi', son_tarih: 'İhtiyaç tarihi' }, dugmeYazisi: 'Farkları gör',
  },
];

// Varyantı olmayan ya da tanınmayan olayda konu şablonu geçer (undefined).
export const olaySablonuBul = (tur: string, varyant: string | null): EpostaOlaySablonu | undefined =>
  EPOSTA_OLAY_SABLONLARI.find((o) => o.tur === tur && (o.varyant ?? null) === varyant);
