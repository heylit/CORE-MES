// Toplantılar (3448) sabitleri: zod taşımaz, istemci değer olarak ithal eder (eslint.config.js ZODSUZ).
import type { Islem } from '../islemler.ts';
export const TOPLANTI_TURLERI = ['uretim', 'musteri', 'proje', 'kalite', 'muhendislik', 'diger'] as const;
export type ToplantiTuru = (typeof TOPLANTI_TURLERI)[number];
export const TOPLANTI_TUR_ADLARI: Readonly<Record<ToplantiTuru, string>> = {
  uretim: 'Üretim', musteri: 'Müşteri', proje: 'Proje', kalite: 'Kalite', muhendislik: 'Mühendislik', diger: 'Diğer',
};
export const TOPLANTI_DURUMLARI = ['planlandi', 'yapildi', 'iptal'] as const;
export type ToplantiDurumu = (typeof TOPLANTI_DURUMLARI)[number];
export const TOPLANTI_DURUM_ADLARI: Readonly<Record<ToplantiDurumu, string>> = { planlandi: 'Planlandı', yapildi: 'Yapıldı', iptal: 'İptal' };
// Konu toplantının ana ilgili kaydıdır (4142); serbest konuda bağ yoktur, konu başlıktır. Öteki ilgili kayıtlar ayrıca tutulur.
export const KONU_TURLERI = ['proje', 'uretim-emri', 'firma', 'rfq', 'siparis', 'malzeme', 'serbest'] as const;
export type KonuTuru = (typeof KONU_TURLERI)[number];
export const KONU_TUR_ADLARI: Readonly<Record<KonuTuru, string>> = {
  proje: 'Proje', 'uretim-emri': 'Üretim emri', firma: 'Firma', rfq: 'RFQ', siparis: 'Sipariş', malzeme: 'Malzeme', serbest: 'Serbest konu',
};
// 4142: toplantının ilgili kaydı olabilen türler (seçici ve konu araması). Sıra seçicideki sıradır. Ana kayıt dahil en çok ILGILI_EN_COK.
export const ILGILI_KAYIT_TURLERI = ['rfq', 'siparis', 'uretim-emri', 'proje', 'malzeme', 'firma'] as const;
export type IlgiliKayitTuru = (typeof ILGILI_KAYIT_TURLERI)[number];
export const ILGILI_KAYIT_TUR_ADLARI: Readonly<Record<IlgiliKayitTuru, string>> = {
  rfq: 'RFQ', siparis: 'Sipariş', 'uretim-emri': 'Üretim emri', proje: 'Proje', malzeme: 'Malzeme', firma: 'Firma',
};
export const ILGILI_EN_COK = 10;
export const AKSIYON_DURUMLARI = ['acik', 'bitti', 'iptal'] as const;
export type AksiyonDurumu = (typeof AKSIYON_DURUMLARI)[number];
export const AKSIYON_DURUM_ADLARI: Readonly<Record<AksiyonDurumu, string>> = { acik: 'Açık', bitti: 'Bitti', iptal: 'İptal' };
export const TOPLANTI_KAPSAMLARI = ['yaklasan', 'gecmis'] as const;
export type ToplantiKapsami = (typeof TOPLANTI_KAPSAMLARI)[number];

// 3842 a: toplantı türü şablonu. Şablon kodda tanımlıdır; tür seçilince gündemi, süresi ve sistemden girdi blokları gelir.
export const TOPLANTI_SABLONLARI = ['uretim-gg', 'devir-teslim', 'hazirlik-gg', 'devreye-alma', 'uretilebilirlik-gg'] as const;
export type ToplantiSablonu = (typeof TOPLANTI_SABLONLARI)[number];
export const GIRDI_BLOKLARI = [
  'uretim', 'oee', 'durus', 'vardiya-durus', 'duran-tezgahlar', 'yarim-isler', 'siradaki-isler', 'kalite', 'onceki-aksiyonlar', 'proje-hazirlik', 'rfq-ozet', 'rfq-dosyalar', 'rfq-on-teknik',
] as const;
export type GirdiBlogu = (typeof GIRDI_BLOKLARI)[number];
// konuTuru: şablon bir konu türü üzerine kuruluysa form şablon seçilince konuyu o türe çevirir (kullanıcı sonra değiştirebilir).
export interface SablonTanimi { ad: string; kisaAd: string; tur: ToplantiTuru; sureDk: number; gundem: readonly string[]; girdiler: readonly GirdiBlogu[]; konuTuru?: KonuTuru }
export const SABLON_TANIMLARI: Readonly<Record<ToplantiSablonu, SablonTanimi>> = {
  'uretim-gg': {
    ad: 'Günlük Üretim Gözden Geçirme', kisaAd: 'Üretim GG', tur: 'uretim', sureDk: 15,
    gundem: ['Güvenlik', 'Kalite', 'Teslim', 'Verim', 'İnsan'],
    girdiler: ['onceki-aksiyonlar', 'uretim', 'oee', 'durus', 'kalite'],
  },
  // Vardiya değişiminde biten vardiya devreder; girdiler o vardiyanın saat aralığından okunur (TOP-16).
  'devir-teslim': {
    ad: 'Vardiya Devir-Teslim', kisaAd: 'Devir-Teslim', tur: 'uretim', sureDk: 10,
    gundem: ['Güvenlik', 'Duran tezgahlar', 'Yarım kalan işler', 'Kalite', 'Devreden notlar'],
    girdiler: ['onceki-aksiyonlar', 'vardiya-durus', 'duran-tezgahlar', 'yarim-isler', 'kalite'],
  },
  // Sıradaki işlerin hazırlığı: istasyonda bekleyen iş emirleri ve şu an duran tezgahlar.
  'hazirlik-gg': {
    ad: 'Üretim Hazırlık Gözden Geçirme', kisaAd: 'Hazırlık GG', tur: 'uretim', sureDk: 15,
    gundem: ['Güvenlik', 'Malzeme', 'Program ve çizim', 'Takım ve aparat', 'İlk parça onayı'],
    girdiler: ['onceki-aksiyonlar', 'siradaki-isler', 'duran-tezgahlar'],
  },
  // 3904-2 a: teklif sonrası devreye alma; konu siparişten açılan projedir, girdi projenin hazırlık görevleridir. Üretime aktarma Hazırlık
  // ekranında kalır; toplantı eksik maddeye aksiyon açar.
  'devreye-alma': {
    ad: 'Devreye Alma (Kick-off)', kisaAd: 'Kick-off', tur: 'proje', sureDk: 60,
    gundem: ['Sipariş ve termin', 'Çizim ve revizyon', 'Rota ve proses', 'Malzeme ve tedarik', 'Takım ve aparat', 'Kalite planı ve ilk parça', 'Sorumlular ve tarihler', 'Üretime aktarma'],
    girdiler: ['onceki-aksiyonlar', 'proje-hazirlik'], konuTuru: 'proje',
  },
  'uretilebilirlik-gg': {
    ad: 'Üretilebilirlik Gözden Geçirme', kisaAd: 'Üretilebilirlik GG', tur: 'muhendislik', sureDk: 45,
    gundem: ['Parça ve talep', 'Teknik şartlar ve toleranslar', 'Malzeme ve tedarik', 'Proses ve tezgah uygunluğu', 'Ölçüm ve kalite', 'Riskler', 'Sonuç önerisi'],
    girdiler: ['onceki-aksiyonlar', 'rfq-ozet', 'rfq-dosyalar', 'rfq-on-teknik'], konuTuru: 'rfq',
  },
};
export const GIRDI_BLOK_ADLARI: Readonly<Record<GirdiBlogu, string>> = {
  uretim: 'Dün üretim', oee: 'OEE (dün)', durus: 'En uzun duruşlar (dün)', 'vardiya-durus': 'Devreden vardiyanın duruşları',
  'duran-tezgahlar': 'Şu an duran tezgahlar', 'yarim-isler': 'Yarım kalan işler', 'siradaki-isler': 'Sıradaki işler', kalite: 'Kalite', 'onceki-aksiyonlar': 'Önceki toplantılardan açık aksiyonlar', 'proje-hazirlik': 'Projenin hazırlık görevleri',
  'rfq-ozet': 'RFQ özeti', 'rfq-dosyalar': 'RFQ dosyaları', 'rfq-on-teknik': 'Ön teknik değerlendirme ve Go/No-Go',
};
// Kapanmış toplantıda da canlı okunan bloklar (TOP-19): RFQ başkasına kopyalanmaz, kapanış görüntüsünde saklanmaz.
export const KAPANISTA_CANLI_BLOKLAR: readonly GirdiBlogu[] = ['rfq-ozet', 'rfq-dosyalar', 'rfq-on-teknik'];
export const KATILIM_DURUMLARI = ['geldi', 'gelmedi', 'mazeretli'] as const;
export type KatilimDurumu = (typeof KATILIM_DURUMLARI)[number];
export const KATILIM_DURUM_ADLARI: Readonly<Record<KatilimDurumu, string>> = { geldi: 'Geldi', gelmedi: 'Gelmedi', mazeretli: 'Mazeretli' };

export const KATILIMCI_EN_COK = 60;
export const GUNDEM_EN_COK = 30;
// Girdiler ucu 'oturum' değildir (ADR 0007 madde 4 listesine girmez): toplantı sayfası, toplantı okuma ya da yazma, ya da bir girdi
// bloğunun kaynak işlemi gerekir; toplantının görünürlüğü (TOP-6) ve blok başına süzme (TOP-14) serviste ayrıca geçer.
export const GIRDI_OKUMA_ISLEMLERI: readonly [Islem, ...Islem[]] = ['sayfa.toplantilar', 'toplantilar.oku', 'toplantilar.yaz', 'oee.oku', 'kalite-merkezi.oku'];
// Toplantı çizimleri ucu da 'oturum' değildir: Çizim Merkezi okuma işlemi gerekir (belge-merkezi CIZIM_OKUYAN_ISLEMLER ile aynı liste;
// servis ayrıca belge-merkezi/disari ile denetler). İşlemi olmayan katılımcıya ekran istek atmadan yetki cümlesini gösterir.
export const CIZIM_GOREN_ISLEMLER: readonly [Islem, ...Islem[]] = ['sayfa.cizimler', 'belge-merkezi.oku'];
