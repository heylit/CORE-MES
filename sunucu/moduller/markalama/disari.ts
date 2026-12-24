import type { Db } from '#cekirdek/db.ts';
import type { KayitAramaKaynagi } from '#paylasilan/kayit-aramasi.ts';
import { seriKayitAra } from './servis.ts';

// Genel arama (Ctrl K): seri no. Sayfayı gören arar; yol Seri izleme ekranıdır, okuma yetkisi sayfanınkiyle aynı.
export const kayitAramaKaynaklari: readonly KayitAramaKaynagi<Db>[] = [
  { tur: 'seri', yetki: ['sayfa.markalama'], ara: (db, istek) => seriKayitAra(db, istek.q, istek.sinir) },
];
export { malzemeKartiIzleri } from './sorgular.ts';
// Tanımın rota operasyonu (3250 b): rota yürürlükteki operasyonları verir; bağı kablolama.ts kurar (ADR 0006 madde 6).
export { operasyonCozucusuKaydet as markalamaOperasyonCozucusu } from './servis.ts';
// 4072: markalama istasyonuna giden rota adımlarını rota verir; bağı kablolama/markalama.ts kurar.
export { kaynakAdimCozucusuKaydet as markalamaKaynakAdimCozucusu } from './servis.ts';
export type { KaynakAdimCozucusu as MarkalamaKaynakAdimCozucusu } from './servis.ts';
export type { MarkalamaOperasyonu, OperasyonCozucusu } from './servis.ts';
// 4527: markalanan malzemelerin hammadde lotu stoktan, sevki sevkiyattan; bağı kablolama/markalama.ts kurar.
export { emirLotCozucusuKaydet as markalamaEmirLotCozucusu } from './servis.ts';
export type { EmirLotCozucusu as MarkalamaEmirLotCozucusu } from './servis.ts';
export { emirSevkCozucusuKaydet as markalamaEmirSevkCozucusu } from './servis.ts';
// Değişiklik Yönetimi konfigürasyon kilidi (3998-6; 3998 b): tanımların kayıtlı sürümleri (yeni önce); yetki denetlemez.
export { parcaninMarkalamaSurumleri as parcaninMarkalamaTanimlari, type MarkalamaSurumKaydi } from './sorgular.ts';
// 4944: ECO kapanışının seri kanıtı; bağı kablolama kurar, yetki denetlemez.
export { emirSeriOzetleri, type EmirSeriOzeti } from './sorgular.ts';
// ECO kapısı (3908): Değişiklik Yönetimi kablolamada bağlar (o modül markalamayı ithal eder).
export { markalamaEcoKapisiKaydet, type MarkalamaEcoKapisi, type MarkalamaEcoKapisiGirdisi } from './servis.ts';
// Hatalı markalamanın emre yazılmış hurdası; üretim emirleri sayım düzeltmesinde taban sayar (kablolama/uretim-emirleri.ts bağlar).
export { hataliMarkaHurdalari } from './servis.ts';
// 4961: sonradan hurdaya ayrılan parçanın sayımını ve stoğunu yazan (stok); bağı kablolama/markalama.ts kurar.
export { uretimGirisiKaydiKaydet as markalamaUretimGirisiKaydi, uretimGirisiKontroluKaydet as markalamaUretimGirisiKontrolu } from './seri-hurdasi.ts';
