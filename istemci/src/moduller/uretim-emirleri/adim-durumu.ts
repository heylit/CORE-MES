import type { AdimStatusu, ElleYazilanStatu } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { RozetTonu } from '../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';

// Adım Durumu (2893): statünün ekrandaki adı, tonu ve simgesi. Terminal (D4) ve sayfa aynı tabloyu kullanır; metin her zaman yazılır,
// renk tek başına anlam taşımaz. Sıra sunucudaki öncelik sırasıdır (ADIM_STATULERI).
// kisa: matris hücresinde tek satıra sığan ad (3886); tam ad ipucunda ve ekran okuyucuda kalır.
export interface StatuGorunumu { ad: string; kisa: string; ton: RozetTonu; simge: SimgeAdi }
export const STATU: Readonly<Record<AdimStatusu, StatuGorunumu>> = {
  bitti: { ad: 'Bitti', kisa: 'Bitti', ton: 'tamam', simge: 'check' },
  iptal: { ad: 'İptal', kisa: 'İptal', ton: 'pasif', simge: 'x' },
  uretimde: { ad: 'Üretimde', kisa: 'Üretimde', ton: 'bilgi', simge: 'play' },
  duraklatildi: { ad: 'Duraklatıldı', kisa: 'Duraklatıldı', ton: 'uyari', simge: 'pause' },
  durdu: { ad: 'Durdu', kisa: 'Durdu', ton: 'hata', simge: 'stop' },
  fasonda: { ad: 'Fasonda', kisa: 'Fasonda', ton: 'bilgi', simge: 'truck' },
  beklemede: { ad: 'Beklemede', kisa: 'Beklemede', ton: 'uyari', simge: 'pause' },
  program: { ad: 'Program hazır değil', kisa: 'Program', ton: 'hata', simge: 'cpu' },
  cizim: { ad: 'Çizim revizyonu bekleniyor', kisa: 'Çizim rev.', ton: 'hata', simge: 'ruler' },
  yayin: { ad: 'Terminale gönderilmedi', kisa: 'Gönderilmedi', ton: 'uyari', simge: 'flag' },
  makine: { ad: 'Makine hazır değil', kisa: 'Makine', ton: 'uyari', simge: 'wrench' },
  talep: { ad: 'Talep bekliyor', kisa: 'Talep', ton: 'uyari', simge: 'list' },
  siparis: { ad: 'Sipariş bekliyor', kisa: 'Sipariş', ton: 'uyari', simge: 'cart' },
  malzeme: { ad: 'Malzeme bekliyor', kisa: 'Malzeme', ton: 'uyari', simge: 'box' },
  firma: { ad: 'Fason firma bekleniyor', kisa: 'Fason firma', ton: 'uyari', simge: 'truck' },
  bekleme: { ad: 'Bekleme sürüyor', kisa: 'Bekleme', ton: 'uyari', simge: 'clock' },
  baslayabilir: { ad: 'Başlayabilir', kisa: 'Başlayabilir', ton: 'tamam', simge: 'play' },
  onceki: { ad: 'Önceki adımı bekliyor', kisa: 'Önceki adım', ton: 'pasif', simge: 'clock' },
  diger: { ad: 'Diğer', kisa: 'Diğer', ton: 'pasif', simge: 'help' },
};

// 3322: statünün nereden geldiği (sahip modül ya da kayıt). Elle yazılmış statüde ekran "Elle" ve kişiyi yazar.
export const STATU_KAYNAGI: Readonly<Record<AdimStatusu, string>> = {
  bitti: 'Terminal kaydı', iptal: 'Emir iptali', uretimde: 'Terminal kaydı', duraklatildi: 'Terminal kaydı', durdu: 'Terminal kaydı', fasonda: 'Fason hareketi',
  beklemede: 'Emir bekletmesi ya da kalite kararı', program: 'CNC Kurulum', cizim: 'Kalite Merkezi', yayin: 'Üretim', makine: 'İstasyonlar',
  talep: 'Satın alma', siparis: 'Satın alma', malzeme: 'Stok Merkezi', firma: 'Satın alma', bekleme: 'Rota beklemesi', baslayabilir: 'Hazırlık tamam',
  onceki: 'Rota sırası', diger: 'Diğer',
};

// Elle yazılabilen statüler; sunucu aynı listeyi sözleşmede zorlar (ElleYazilanStatu), burada yalnız seçenek sırasıdır.
export const ELLE_YAZILIR: readonly ElleYazilanStatu[] = ['program', 'cizim', 'makine', 'talep', 'siparis', 'malzeme', 'firma', 'fasonda', 'onceki', 'diger'];

export const ADIM_DURUMU_YAZ = 'uretim-emirleri.adim-durumu-yaz';
export const adimDurumuUcu = (emirId: number): string => `/adimli-emirler/${String(emirId)}/adim-durumu`;
export const isEmriKomutu = (emirId: number, isEmriId: number, komut: 'statu-yaz' | 'statu-kaldir' | 'hazirlik-onayla' | 'hazirlik-elle-eksik' | 'hazirlik-onay-kaldir' | 'liste-isaretle' | 'liste-ekle' | 'liste-kaldir' | 'sablon-farki' | 'sablon-farki-kaldir'): string =>
  `/adimli-emirler/${String(emirId)}/is-emirleri/${String(isEmriId)}/${komut}`;
// 3249-2 a: liste maddesinin fotoğrafı; aynı kökenden, oturum çereziyle okunur.
export const listeFotografiUcu = (emirId: number, adimId: number, ozet: string): string =>
  `/adimli-emirler/${String(emirId)}/liste-fotografi/${String(adimId)}/${ozet}`;
