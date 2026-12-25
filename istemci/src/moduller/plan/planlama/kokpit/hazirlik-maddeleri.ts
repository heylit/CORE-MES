import type { HazirlikMaddesi, UYARAN_HAZIRLIK_MADDELERI } from '#paylasilan/sozlesme/uretim-emirleri.ts';

// 4236 K2: Kokpit'in hazırlık maddesi sözlüğü (ad, sahibi, sahibinin sayfası, uyarır mı). Plan alt kattadır (ADR 0006), Üretim Emirleri'nin
// madde sözlüğünü ithal edemez; aynı bilgi burada tutulur. Tip sözleşmeye bağlıdır: yeni madde eklenince ya da uyaran liste değişince
// burası derlenmez. Metinler Üretim Emirleri'ndeki sözlükle aynıdır (uretim-emirleri/hazirlik-bilgisi.ts MADDE).
type Uyaran = (typeof UYARAN_HAZIRLIK_MADDELERI)[number];
export interface KokpitMaddeBilgisi<K extends HazirlikMaddesi = HazirlikMaddesi> {
  ad: string; sahip: string; git: { yol: string; islem: string; ad: string } | null; uyarir: K extends Uyaran ? true : false;
}
export const HAZIRLIK_MADDELERI: { [K in HazirlikMaddesi]: KokpitMaddeBilgisi<K> } = {
  cnc: { ad: 'CNC kurulumu', sahip: 'CNC Kurulum', git: { yol: '/cnc-kurulum', islem: 'sayfa.cnc-kurulum', ad: "CNC Kurulum'da aç" }, uyarir: false },
  cizim: { ad: 'Çizim revizyonu', sahip: 'Kalite Merkezi', git: { yol: '/kalite-merkezi', islem: 'sayfa.kalite-merkezi', ad: 'Çizimi aç' }, uyarir: false },
  rota: { ad: 'Rota yürürlükte', sahip: 'Reçete ve Rota', git: { yol: '/recete-rota', islem: 'sayfa.recete-rota', ad: "Reçete ve Rota'da aç" }, uyarir: true },
  malzeme: { ad: 'Malzeme (girdi stoğu)', sahip: 'Stok Merkezi', git: { yol: '/stok', islem: 'sayfa.stok', ad: "Stok Merkezi'nde aç" }, uyarir: true },
  'takim-omru': { ad: 'Takım ömrü', sahip: 'CNC Kurulum', git: { yol: '/cnc-kurulum', islem: 'sayfa.cnc-kurulum', ad: "CNC Kurulum'da aç" }, uyarir: true },
  'takim-hazirla': { ad: 'Takım hazırla', sahip: 'Planlama', git: { yol: '/plan', islem: 'sayfa.plan', ad: "Planlama'da aç" }, uyarir: true },
  makine: { ad: 'Makine durumu', sahip: 'İstasyonlar', git: { yol: '/istasyonlar', islem: 'sayfa.istasyonlar', ad: "İstasyonlar'da aç" }, uyarir: true },
  yayin: { ad: 'Terminale gönderildi', sahip: 'Üretim', git: { yol: '/arkon/uretim?bolum=tablo&sutunlar=hazirlik', islem: 'sayfa.arkon', ad: "Üretim'de aç" }, uyarir: false },
  talimat: { ad: 'Hazırlık talimatı', sahip: 'Terminal', git: null, uyarir: true },
  'ek-madde': { ad: 'Ek hazırlık maddesi', sahip: 'Üretim', git: { yol: '/arkon/uretim?bolum=tablo&sutunlar=hazirlik', islem: 'sayfa.arkon', ad: "Üretim'de aç" }, uyarir: true },
  aparat: { ad: 'Aparat', sahip: 'Takımhane', git: { yol: '/takimhane/emirler', islem: 'sayfa.takimhane', ad: "Takımhane'de aç" }, uyarir: true },
  'olcu-aleti': { ad: 'Ölçü aleti (kalibrasyon)', sahip: 'Ölçü Aletleri', git: { yol: '/kalibrasyon', islem: 'sayfa.kalibrasyon', ad: "Ölçü Aletleri'nde aç" }, uyarir: true },
  ayna: { ad: 'Ayna / pens / bağlama hazır', sahip: 'Elle onay', git: null, uyarir: true },
  'sifir-noktasi': { ad: 'Sıfır noktası alındı', sahip: 'Elle onay', git: null, uyarir: true },
  'kaynak-sarf': { ad: 'Kaynak teli ve gazı hazır', sahip: 'Elle onay', git: null, uyarir: true },
  wps: { ad: 'Kaynak talimatı (WPS) geçerli', sahip: 'Elle onay', git: null, uyarir: true },
  banyo: { ad: 'Banyo / kabin hazır', sahip: 'Elle onay', git: null, uyarir: true },
  'kontrol-plani': { ad: 'Kontrol planı hazır', sahip: 'Elle onay', git: null, uyarir: true },
  sertifika: { ad: 'Malzeme sertifikası / tedarikçi belgesi geldi', sahip: 'Elle onay', git: null, uyarir: true },
  irsaliye: { ad: 'Sevk irsaliyesi hazır', sahip: 'Elle onay', git: null, uyarir: true },
  'markalama-icerik': { ad: 'Markalama içeriği (yazı, kod, logo) onaylı', sahip: 'Elle onay', git: null, uyarir: true },
  'markalama-program': { ad: 'Markalama programı / şablonu hazır', sahip: 'Elle onay', git: null, uyarir: true },
  'kenar-sarti': { ad: 'Kenar şartı belli (çapak, pah, yüzey)', sahip: 'Elle onay', git: null, uyarir: true },
  'el-aleti': { ad: 'El aletleri ve aşındırıcılar hazır', sahip: 'Elle onay', git: null, uyarir: true },
  'depo-yeri': { ad: 'Depo yeri / raf ayrıldı', sahip: 'Elle onay', git: null, uyarir: true },
  ambalaj: { ad: 'Ambalaj malzemesi hazır', sahip: 'Elle onay', git: null, uyarir: true },
  'paket-etiketi': { ad: 'Etiket ve paketleme talimatı hazır', sahip: 'Elle onay', git: null, uyarir: true },
  'talimat-okundu': { ad: 'Talimat okundu', sahip: 'Terminal (okuma defteri)', git: null, uyarir: false },
};
