// Toplantılar (3448) sabitleri: zod taşımaz, istemci değer olarak ithal eder (eslint.config.js ZODSUZ).
import type { Islem } from '../islemler.ts';
export const TOPLANTI_TURLERI = ['uretim', 'musteri', 'proje', 'kalite', 'diger'] as const;
export type ToplantiTuru = (typeof TOPLANTI_TURLERI)[number];
export const TOPLANTI_TUR_ADLARI: Readonly<Record<ToplantiTuru, string>> = {
  uretim: 'Üretim', musteri: 'Müşteri', proje: 'Proje', kalite: 'Kalite', diger: 'Diğer',
};
export const TOPLANTI_DURUMLARI = ['planlandi', 'yapildi', 'iptal'] as const;
export type ToplantiDurumu = (typeof TOPLANTI_DURUMLARI)[number];
export const TOPLANTI_DURUM_ADLARI: Readonly<Record<ToplantiDurumu, string>> = { planlandi: 'Planlandı', yapildi: 'Yapıldı', iptal: 'İptal' };
// Konu bağı en çok birdir; serbest konuda bağ yoktur, konu başlıktır.
export const KONU_TURLERI = ['proje', 'uretim-emri', 'firma', 'serbest'] as const;
export type KonuTuru = (typeof KONU_TURLERI)[number];
export const KONU_TUR_ADLARI: Readonly<Record<KonuTuru, string>> = { proje: 'Proje', 'uretim-emri': 'Üretim emri', firma: 'Firma', serbest: 'Serbest konu' };
export const AKSIYON_DURUMLARI = ['acik', 'bitti', 'iptal'] as const;
export type AksiyonDurumu = (typeof AKSIYON_DURUMLARI)[number];
export const AKSIYON_DURUM_ADLARI: Readonly<Record<AksiyonDurumu, string>> = { acik: 'Açık', bitti: 'Bitti', iptal: 'İptal' };
export const TOPLANTI_KAPSAMLARI = ['yaklasan', 'gecmis'] as const;
export type ToplantiKapsami = (typeof TOPLANTI_KAPSAMLARI)[number];

// 3842 a: toplantı türü şablonu. Şablon kodda tanımlıdır; tür seçilince gündemi, süresi ve sistemden girdi blokları gelir.
export const TOPLANTI_SABLONLARI = ['uretim-gg', 'devir-teslim', 'hazirlik-gg'] as const;
export type ToplantiSablonu = (typeof TOPLANTI_SABLONLARI)[number];
export const GIRDI_BLOKLARI = [
  'uretim', 'oee', 'durus', 'vardiya-durus', 'duran-tezgahlar', 'yarim-isler', 'siradaki-isler', 'kalite', 'onceki-aksiyonlar',
] as const;
export type GirdiBlogu = (typeof GIRDI_BLOKLARI)[number];
export interface SablonTanimi { ad: string; kisaAd: string; tur: ToplantiTuru; sureDk: number; gundem: readonly string[]; girdiler: readonly GirdiBlogu[] }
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
};
export const GIRDI_BLOK_ADLARI: Readonly<Record<GirdiBlogu, string>> = {
  uretim: 'Dün üretim', oee: 'OEE (dün)', durus: 'En uzun duruşlar (dün)', 'vardiya-durus': 'Devreden vardiyanın duruşları',
  'duran-tezgahlar': 'Şu an duran tezgahlar', 'yarim-isler': 'Yarım kalan işler', 'siradaki-isler': 'Sıradaki işler', kalite: 'Kalite', 'onceki-aksiyonlar': 'Önceki toplantılardan açık aksiyonlar',
};
export const KATILIM_DURUMLARI = ['geldi', 'gelmedi', 'mazeretli'] as const;
export type KatilimDurumu = (typeof KATILIM_DURUMLARI)[number];
export const KATILIM_DURUM_ADLARI: Readonly<Record<KatilimDurumu, string>> = { geldi: 'Geldi', gelmedi: 'Gelmedi', mazeretli: 'Mazeretli' };

export const KATILIMCI_EN_COK = 60;
export const GUNDEM_EN_COK = 30;
// Girdiler ucu 'oturum' değildir (ADR 0007 madde 4 listesine girmez): toplantı sayfası, toplantı okuma ya da yazma, ya da bir girdi
// bloğunun kaynak işlemi gerekir; toplantının görünürlüğü (TOP-6) ve blok başına süzme (TOP-14) serviste ayrıca geçer.
export const GIRDI_OKUMA_ISLEMLERI: readonly [Islem, ...Islem[]] = ['sayfa.toplantilar', 'toplantilar.oku', 'toplantilar.yaz', 'oee.oku', 'kalite-merkezi.oku'];
