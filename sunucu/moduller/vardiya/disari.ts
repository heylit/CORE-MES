// Plan (K3) kaynak takvimini `calismaTakvimleri` ile tek okumada alır; `gunYaz` stüdyonun "bir gün kapalı olursa" canlıya almasıdır
// (çağıranın transaction'ında; VR-03 ve VR-09 çağıran kişiye göre denetlenir).
// Arkon planlı duruş takvimi (kart #519) `planliDuruslarinHepsi` ile okur, `planliDurusYaz` ve `planliDurusSilArkon` ile yazar (çağıranın
// transaction'ında; `vardiya.durus-yaz`, kapsam ve kurallar çağıran kişiye göre denetlenir; Arkon belge sürümü kilitten sonra `guncelMi` ile).
export {
  calismaSuresi, calismaTakvimi, calismaTakvimleri, gunYaz, makinePlanliDuruslari, panoPlanliDuruslari, planliDuruslarinHepsi, planliDurusSilArkon, planliDurusYaz, takvimAnahtari, takvimGunleri,
} from './servis.ts';
export type { ArkonDurusHedefi, ArkonDurusSonucu, IstasyonDurusu, MakineDurusu, PlanliDurusKaydi, TakvimAraligiGirdisi, TakvimKaynagi } from './servis.ts';
// Arkon (A7, #517) vardiya saatlerini ve molalarını buradan okur; Arkon'da vardiya yazılmaz. Haftanın hangi günü hangi vardiyanın
// çalıştığını (`vardiyaMatrisi`, takvim ekranının matrisi) ve tatil günlerini (`takvimGunleri`) de buradan okur.
export { vardiyaMatrisi, vardiyaTanimlari } from './servis.ts';
// 4888: geçmişi okuyan rapor vardiya saatini o günün düzeninden alır (`vardiyaTanimlari` bugünkü düzendir).
export { gunlerinVardiyaTanimlari } from './servis.ts';
// Kişi -> vardiya (takvim ekranının `kisiVardiyalari` alanıyla aynı okuma). Satış teklifi denemesi (R&R) sunucuda takvim ekini bununla ve
// `vardiyaMatrisi` ile kurar. Vardiyası olmayan kişi listede yoktur. Yetki denetlemez: çağıran uç denetler.
export { kisiVardiyalari } from './servis.ts';
// Aynı bilgi verilen günün düzeninden (yemek sayısı); `kisiVardiyalari` bugünkü düzendir.
export { gununKisiVardiyalari } from './servis.ts';
// 4931 D2: planın okuması. Bugünkü düzen, bugünkünden farklıysa dünkü ve bugünden sonra başlayan dönemler tek anlık görüntüden gelir;
// yukarıdaki okumalar yalnız bugünün düzenidir. Düzen değişince `duzenDegistiDinle` komutla aynı işlemde haber verir (sunucu/kablolama).
export { planDuzenleri } from './ileri.ts';
export type { PlanDuzeni } from './ileri.ts';
export { duzenDegistiDinle } from './servis.ts';
export type { DuzenDegistiOlayi } from './servis.ts';
// Tek tanım (kullanıcı kararı "Tek tanım"): iş merkezi x vardiya kadrosu (kişiler ve atama payı, sent) ve iş merkezinin çalışan makine sayısı.
// İstasyonlar ve Vardiya ekranları, kapasite ve OEE kişi ve makine sayısını yalnız buradan alır.
export { calisirMakineSayilari, isMerkeziKisiPaylari, vardiyaKadrosu } from './servis.ts';
export type { KadroSatiri } from './kurallar.ts';
// Arkon gün kaydı (anomali, emek verimi) gece vardiyasını başladığı güne yazar: o gün başlayan vardiyaların aralıkları ve bitişi.
// Toplu sürüm (`basladigiGunTakvimleri`) kişi x gün okumasını tek hesap turunda yapar.
export { basladigiGunTakvimi, basladigiGunTakvimleri } from './servis.ts';
export type { BasladigiGun } from './servis.ts';
export { andakiVardiyalar, vardiyaSaatleri } from './servis.ts';
export type { AndakiVardiya } from './servis.ts';
export type { Vardiya } from '#paylasilan/sozlesme/vardiya.ts';
export type { KaynakTakvimi } from '#paylasilan/sozlesme/vardiya.ts';
// Takvim (891): aralıkta başlayan tek seferlik planlı duruşlar; yetki denetlemez, çağıran denetler.
export { takvimKayitlari } from './servis.ts';
// 2452: kişi başına iş günleri (kişi > departman > tesis varsayılanı; iş merkezi olan kişi üretim matrisinden; yoksa İK ayarı). Satın alma
// hatırlatmaları ve İK izin sayımı okur. `tesisIsGunleri` alıcısız sayım içindir; `isGunuSonrasi` saftır. Yetki denetlemez.
export { departmanIsGunleri, kisilerinIsGunleri, tesisIsGunleri } from './servis.ts';
export type { KisiIsGunleri } from './servis.ts';
export { isGunuSonrasi } from './kurallar.ts';
export type { IsGunuKaynagi } from './kurallar.ts';

// 4970: Denetim Kaydı'nda kaydın görünen numarası; yetki denetlemez, çağıran uç denetler.
export * as denetimEtiketleri from './denetim-etiketi/sorgular.ts';
