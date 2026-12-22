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
const GKK = 'kalite-merkezi.gkk-yapildi';
const GKK_ADLARI = { bagli_kayit: 'Mal kabul ve sipariş', firma: 'Tedarikçi', islem_yapan: 'Kontrolü yapan' } as const;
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
  {
    tur: 'satin-alma.siparis-bekliyor', ad: 'Teklif onaylandı, sipariş bekliyor', sinif: 'is', simge: 'cart', serit: 'turuncu', akis: ['satin-alma', 4],
    govde: 'Merhaba {alici_adi},\n\nTedarikçi seçimi onaylandı. Şimdi siparişi verebilirsin.',
    tabloAlanlari: ['kayit_no', 'firma', 'son_tarih', 'oncelik', 'islem_yapan', 'miktar'],
    alanAdlari: { firma: 'Tedarikçi', son_tarih: 'İhtiyaç tarihi', islem_yapan: 'Onaylayan' }, dugmeYazisi: 'Siparişi ver',
  },
  {
    tur: 'satin-alma.siparis-verildi', ad: 'Talebin sipariş edildi', sinif: 'bilgi', simge: 'cart', serit: 'yesil', akis: ['satin-alma', 4],
    govde: 'Merhaba {alici_adi},\n\nSatın alma talebinin siparişi verildi. Beklenen teslim aşağıdadır.',
    tabloAlanlari: ['kayit_no', 'bagli_kayit', 'firma', 'son_tarih', 'islem_yapan', 'miktar'],
    alanAdlari: { kayit_no: 'Talep no', bagli_kayit: 'Sipariş no', firma: 'Tedarikçi', son_tarih: 'Beklenen teslim', islem_yapan: 'Siparişi veren' }, dugmeYazisi: 'Talebimi aç',
  },
  {
    tur: 'satin-alma.talep-onaylandi', varyant: 'talep', ad: 'Satın alma talebin onaylandı', sinif: 'bilgi', simge: 'cart', serit: 'yesil', akis: ['satin-alma', 1],
    govde: 'Merhaba {alici_adi},\n\nTalebin onaylandı ve satın almaya geçti. Sırada tedarikçi teklifleri var.',
    tabloAlanlari: ['kayit_no', 'son_tarih', 'islem_yapan', 'tarih', 'miktar'], alanAdlari: { son_tarih: 'İhtiyaç tarihi', islem_yapan: 'Onaylayan' }, dugmeYazisi: 'Talebimi aç',
  },
  {
    tur: 'satin-alma.talep-onaylandi', varyant: 'teklif', ad: 'Tedarikçi seçimi onaylandı', sinif: 'bilgi', simge: 'cart', serit: 'yesil', akis: ['satin-alma', 3],
    govde: 'Merhaba {alici_adi},\n\nTalebin için seçilen teklif onaylandı. Satın alma siparişi verecek.',
    tabloAlanlari: ['kayit_no', 'son_tarih', 'islem_yapan', 'tarih', 'miktar'], alanAdlari: { son_tarih: 'İhtiyaç tarihi', islem_yapan: 'Onaylayan' }, dugmeYazisi: 'Talebimi aç',
  },
  {
    tur: 'satin-alma.talep-reddedildi', varyant: 'talep', ad: 'Satın alma talebin reddedildi', sinif: 'bilgi', simge: 'alert', serit: 'kirmizi', akis: ['satin-alma', 1], olumsuz: true,
    govde: 'Merhaba {alici_adi},\n\nTalebin reddedildi. Gerekçe talebin içindedir; düzeltip yeniden onaya gönderebilirsin.',
    tabloAlanlari: ['kayit_no', 'son_tarih', 'islem_yapan', 'tarih', 'miktar'], alanAdlari: { son_tarih: 'İhtiyaç tarihi', islem_yapan: 'Reddeden' }, dugmeYazisi: 'Talebimi aç',
  },
  {
    tur: 'satin-alma.talep-reddedildi', varyant: 'teklif', ad: 'Tedarikçi seçimi onaylanmadı', sinif: 'bilgi', simge: 'alert', serit: 'kirmizi', akis: ['satin-alma', 3], olumsuz: true,
    govde: 'Merhaba {alici_adi},\n\nTalebin için yapılan tedarikçi seçimi onaylanmadı ve satın almaya geri döndü. Senden bir işlem beklenmiyor.',
    tabloAlanlari: ['kayit_no', 'son_tarih', 'islem_yapan', 'tarih', 'miktar'], alanAdlari: { son_tarih: 'İhtiyaç tarihi', islem_yapan: 'Karar veren' }, dugmeYazisi: 'Talebimi aç',
  },
  {
    tur: 'stok.mal-kabul-yapildi', ad: 'Mal kabul yapıldı', sinif: 'bilgi', simge: 'clipboard-check', serit: 'yesil', akis: ['satin-alma', 5],
    govde: 'Merhaba {alici_adi},\n\nBeklediğin malzeme geldi ve mal kabulü yapıldı.',
    tabloAlanlari: ['kayit_no', 'bagli_kayit', 'firma', 'islem_yapan', 'tarih', 'miktar'],
    alanAdlari: { bagli_kayit: 'Sipariş no', firma: 'Tedarikçi' }, dugmeYazisi: 'Mal kabulü aç',
  },
  {
    tur: 'stok.gkk-bekliyor', ad: 'Mal kabul yapıldı, GKK bekliyor', sinif: 'is', simge: 'clipboard-check', serit: 'turuncu', akis: ['satin-alma', 6],
    govde: 'Merhaba {alici_adi},\n\nMal kabulü yapılan malzeme karantinada ve giriş kalite kontrolünü (GKK) bekliyor. Kontrol yapılana kadar üretimde kullanılamaz.',
    tabloAlanlari: ['kayit_no', 'bagli_kayit', 'firma', 'islem_yapan', 'tarih', 'miktar'],
    alanAdlari: { bagli_kayit: 'Sipariş no', firma: 'Tedarikçi', islem_yapan: 'Mal kabulü yapan' }, dugmeYazisi: 'Giriş kontrolünü aç',
  },
  {
    tur: GKK, varyant: 'kabul', ad: 'GKK yapıldı: kabul', sinif: 'bilgi', simge: 'clipboard-check', serit: 'yesil', akis: ['satin-alma', 6],
    govde: 'Merhaba {alici_adi},\n\nGiriş kalite kontrolü (GKK) bitti ve malzeme kabul edildi. Rafa yerleştirilebilir ve üretimde kullanılabilir.',
    tabloAlanlari: ['kayit_no', 'bagli_kayit', 'firma', 'sonuc', 'islem_yapan', 'tarih', 'miktar'], alanAdlari: GKK_ADLARI, dugmeYazisi: 'Mal kabulü aç',
  },
  {
    tur: GKK, varyant: 'kismi', ad: 'GKK bitti: bir kısmı hatalı', sinif: 'bilgi', simge: 'clipboard-check', serit: 'turuncu', akis: ['satin-alma', 6],
    govde: 'Merhaba {alici_adi},\n\nBelgedeki bütün kalemlerin giriş kalite kontrolü (GKK) bitti. Kabul edilen miktar rafa yerleştirilebilir ve üretimde kullanılabilir; hatalı miktar aşağıda ayrıca yazılıdır.',
    tabloAlanlari: ['kayit_no', 'bagli_kayit', 'firma', 'sonuc', 'islem_yapan', 'tarih', 'miktar'], alanAdlari: GKK_ADLARI, dugmeYazisi: 'Mal kabulü aç',
  },
  {
    tur: GKK, varyant: 'hatali', ad: 'GKK yapıldı: hatalı miktar var', sinif: 'bilgi', simge: 'alert', serit: 'kirmizi', akis: ['satin-alma', 6], olumsuz: true,
    govde: 'Merhaba {alici_adi},\n\nGiriş kalite kontrolünde (GKK) hatalı miktar çıktı. Hatalı kısım karantinada kaldı ve kalite kararını bekliyor.',
    tabloAlanlari: ['kayit_no', 'bagli_kayit', 'firma', 'sonuc', 'islem_yapan', 'tarih', 'miktar'], alanAdlari: GKK_ADLARI, dugmeYazisi: 'Mal kabulü aç',
  },
  {
    tur: GKK, varyant: 'karar', ad: 'GKK kararı: {sonuc}', sinif: 'bilgi', simge: 'clipboard-check', serit: 'turuncu', akis: ['satin-alma', 6],
    govde: 'Merhaba {alici_adi},\n\nGiriş kontrolünde hatalı çıkan miktar için kalite kararı verildi. Sonuç aşağıdadır.',
    tabloAlanlari: ['kayit_no', 'bagli_kayit', 'firma', 'sonuc', 'islem_yapan', 'tarih', 'miktar'],
    alanAdlari: { ...GKK_ADLARI, islem_yapan: 'Kararı veren' }, dugmeYazisi: 'Mal kabulü aç',
  },
  {
    tur: 'kalite-merkezi.gkk-karar-bekliyor', ad: 'GKK hatalı, kalite kararı bekliyor', sinif: 'is', simge: 'clipboard-check', serit: 'turuncu', akis: ['satin-alma', 6],
    govde: 'Merhaba {alici_adi},\n\nGiriş kalite kontrolünde (GKK) hatalı miktar çıktı. Sen karar verene kadar (kabul, şartlı kabul ya da ret) hatalı kısım karantinada bekler.',
    tabloAlanlari: ['kayit_no', 'bagli_kayit', 'firma', 'islem_yapan', 'tarih', 'miktar'], alanAdlari: GKK_ADLARI, dugmeYazisi: 'Karar ver',
  },
  {
    tur: 'stok.fason-gkk-bekliyor', ad: 'Fason döndü, GKK bekliyor', sinif: 'is', simge: 'clipboard-check', serit: 'turuncu', akis: null,
    govde: 'Merhaba {alici_adi},\n\nFasondan dönen parça karantinada ve giriş kalite kontrolünü (GKK) bekliyor. Kontrol yapılana kadar sıradaki adım başlayamaz.',
    tabloAlanlari: ['kayit_no', 'bagli_kayit', 'firma', 'islem_yapan', 'tarih', 'miktar'],
    alanAdlari: { kayit_no: 'Üretim emri', bagli_kayit: 'Fason adımı', firma: 'Fason firma', islem_yapan: 'Mal kabulü yapan' }, dugmeYazisi: 'Giriş kontrolünü aç',
  },
  {
    tur: 'kalite-merkezi.fason-gkk-yapildi', ad: 'Fason dönüşünün GKK\'sı yapıldı', sinif: 'bilgi', simge: 'clipboard-check', serit: 'mavi', akis: null,
    govde: 'Merhaba {alici_adi},\n\nFasondan dönen parçaların giriş kalite kontrolü (GKK) bitti. Karar bekleyen parça kalmadı.',
    tabloAlanlari: ['kayit_no', 'bagli_kayit', 'firma', 'sonuc', 'islem_yapan', 'tarih', 'miktar'],
    alanAdlari: { kayit_no: 'Üretim emri', bagli_kayit: 'Fason adımı', firma: 'Fason firma', islem_yapan: 'Kontrolü yapan' }, dugmeYazisi: 'Üretim emri işlerini aç',
  },
];

// Varyantı olmayan ya da tanınmayan olayda konu şablonu geçer (undefined).
export const olaySablonuBul = (tur: string, varyant: string | null): EpostaOlaySablonu | undefined =>
  EPOSTA_OLAY_SABLONLARI.find((o) => o.tur === tur && (o.varyant ?? null) === varyant);
