// CNC Kurulum'un ham ekranı malzemenin 3B analizini ve ham önerisini buradan okur (1703 a). Yetki denetlemez: çağıran kendi
// okuma işlemini ister; geometri.oku istenmez.
export { malzemeGeometrisi } from './servis.ts';
export type { MalzemeGeometrisi } from './servis.ts';
// Yüzey işaretlemenin işlem listesi (kart 2144, 2140-3): rota yürürlükteki revizyonun yüzey işlemi adımlarını verir; bağı kablolama.ts kurar
// (ADR 0006 madde 6). Bağ kurulmadıysa liste boştur ve neden 'rota-bagli-degil'.
export { yuzeyAdimlariCozucusuKaydet as yuzeyAdimlariCozucusu } from './servis.ts';
export type { YuzeyAdimlariCozucusu } from './servis.ts';
export type { GeometriYuzeyAdimi } from '#paylasilan/sozlesme/geometri.ts';
// 3B süre kartı (3278 D): rota yürürlükteki talaşlı adımlarını verir (yalnız okuma); bağı kablolama.ts kurar (ADR 0006 madde 6).
export { talasliAdimCozucusuKaydet as talasliAdimCozucusu } from './servis.ts';
export type { TalasliAdimCozucusu, TalasliRotaAdimi } from './servis.ts';
export type { GeometriTalasliAdim } from '#paylasilan/sozlesme/geometri.ts';
// Rota talimat sahnesi (3209 a): malzemenin yayındaki 3B model revizyonları; kayıtta model sahipliği denetimi. Yetki denetlemez.
export { malzemeModelRevizyonlari } from './servis.ts';
// Terminalin 3B montaj sahnesi (3209 a): sahnenin model revizyonunun dosyası. Yetki ve sahiplik denetlemez; çağıran (arkon) iş, talimat ve
// sahne bağını, ardından modelin ürünün yayındaki modeli olduğunu denetler.
export { modelDosyasi } from './servis.ts';
// Benzer parçadan ön rota (4405): malzemenin 3B modeline en çok benzeyen öbür malzemeler (şekil imzası). Yetki denetlemez; çağıran
// (proses) kendi okuma işlemini ister.
export { benzerMalzemeler } from './servis.ts';
export type { BenzerDurumu, BenzerMalzeme, BenzerMalzemeler, BenzerOlcu } from './servis.ts';
// Özellikten operasyon önerisi (4406, CAPP K2): malzemenin seçili 3B modelinden parça tipi ve tanınan özelliklerin özeti. Tanıma yoksa
// özet null ve durum nedenini söyler (0 adet sayılmaz). Yetki denetlemez; çağıran (proses) kendi okuma işlemini ister.
export { malzemeOzellikOzeti } from './servis.ts';
export type { MalzemeOzellikOzeti, OzellikOzetiDurumu } from './servis.ts';
export type { CepSayimi, GeometriTipi, OzellikSayimi, OzetCebi, OzetDeligi, OzetKanali } from './kurallar.ts';
export type { GeometriTanimaDurumu } from '#paylasilan/sozlesme/geometri.ts';
// Süre önerisi (4407, CAPP K3): malzemenin talaştan süre tahmini (kalibreyse kalibre aralık); yalnız kontrol satırı. Yetki denetlemez.
export { malzemeSureOzeti } from './servis.ts';
export type { MalzemeSureOzeti } from './servis.ts';
