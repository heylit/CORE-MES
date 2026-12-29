// Başka modüller (üretim emirleri: emir numarasındaki proje no) projeyi buradan alır. Fonksiyonlar çağıranın db'sini
// kullanır, transaction açmaz, yetki denetlemez (denetim çağıran modülün ucundadır).
export {
  genelProjeHazirla, genelProjeOzeti, projeAdlari, projeKodAdlari, projeKodFirmalari, projeKodHaritasi, projeKoduIleBul, projeNo, projeOzeti as projeGetir, projeSecenekleri, projeSiparisMalzemeleri, siparisinProjeleri, siparisProjeBaglari, siparisTerminiYansit as projeBitisiniSiparisTermineKaydir,
  siparistenProjeAcDisari as siparistenProjeAc, projeyeSiparisEkleDisari as projeyeSiparisEkle,
} from './servis.ts';
export type { ProjeAyrintiOzeti, ProjeOzeti } from './servis.ts';
// TAK-1: Takvim'in proje bitişi ve kilometre taşı kaynakları; yetkiyi çağıran denetler (sayfa.projeler ya da projeler.oku).
export { projeTakvimKayitlari } from './takvim.ts';
// 3905: hazırlık matrisi görev hücrelerini kişinin görebildikleriyle süzer.
export { gorunenGorevIdleri } from './servis.ts';
export { projeAcildiDinle, projeDegistiDinle } from './proje-olaylari.ts';
export type { ProjeOlayi, ProjeOlayiDinleyicisi } from './proje-olaylari.ts';
export type { SiparistenProjeVerisi } from '#paylasilan/sozlesme/projeler.ts';
export { ADIM_EN_COK, hedefYerleri } from './kurallar.ts';
export type { KalemSuzgeci } from './kurallar.ts';
export { hazirlikGorevleri, hazirlikGorevleriAc, hazirlikIsEmriEklendi, hazirlikSablonlari, projeninHazirlikGorevleri } from './hazirlik-gorevleri.ts';
export { hazirlikGerekmezIsaretle, hazirlikGerekmezKaldir, hazirlikGerekmezleri } from './hazirlik-gerekmez.ts';
export type { HazirlikGerekmezi } from './hazirlik-gerekmez.ts';
export type { HazirlikGorevi, HazirlikGorevleriAcVerisi, HazirlikHedefi, HazirlikMaddeBilgisi, HazirlikPlani, HazirlikSablonKalemi } from './hazirlik-gorevleri.ts';
// 3458: Görevleri dağıt ekranı projeye bağlı açık emirleri Üretim Emirleri'nden alır; bağ kablolamadadır.
export { hazirlikHedefCozucusuKaydet } from './dagitim.ts';
export type { HazirlikHedefCozucusu, HazirlikHedefleri } from './dagitim.ts';
// 3405: kademeli uyarı kaynakları (hazırlık görevi ve proje görevi); bağ kablolamadadır.
export { dagitimHazirlikTasi, emirIptalHazirlikKapat, emirlerinAcikHazirlikSayisi, hazirlikKademeKayitlari, kapaliEmirCozucusuKaydet, projeBitisKademeKayitlari, projeGoreviKademeKayitlari } from './hazirlik-kademe.ts';
export type { KapaliEmirCozucusu } from './hazirlik-kademe.ts';
// 3448: projeli toplantının aksiyonu göreve çevrilir; Görevler ekranı görevi her zamanki gibi gösterir.
export { toplantiAksiyonundanGorevAc, toplantiAksiyonGorevleri, toplantiGoreviAc, toplantiGoreviKapat, toplantiGoreviKilitle } from './toplanti-gorevleri.ts';
export { toplantiGoreviDinle } from './toplanti-gorevi-olayi.ts';
export type { ToplantiGoreviVerisi } from './toplanti-gorevleri.ts';
// 4967 PR-2: PFMEA aksiyonunun görevi; yalnız Proses çağırır.
export { pfmeaGoreviAc, pfmeaGoreviGuncelle, pfmeaGoreviKapat, pfmeaGorevleri, pfmeaGorevleriniKilitle } from './pfmea-gorevleri.ts';
export type { PfmeaGorevDurumu, PfmeaGoreviVerisi } from './pfmea-gorevleri.ts';
// APQP teslimatları parçanın proses halkalarını okur; bağ kablolamadadır.
export {
  apqpKontrolPlaniCozucusuKaydet, apqpMsaCozucusuKaydet, apqpOnRotaCozucusuKaydet, apqpParcaCozucusuKaydet, apqpPfmeaCozucusuKaydet, apqpPpapCozucusuKaydet,
  type ApqpKanitCozucusu, type ApqpPpapCozucusu } from './apqp-servis.ts';
export type { ApqpParcaCozucusu, ApqpParcaDosyasi } from './apqp-servis.ts';
// 4020 c: projeden sipariş çıkarılırken kalemlere bağlı emirler; üretim emirleri verir, kablolama.ts kaydeder (ADR 0006).
export { musteriDegisimiKorumasiKaydet } from './musteri-degisimi.ts';
export { siparisEmirCozucusuKaydet } from './siparis-baglari.ts';
// 4612 a: teklif ve siparişin müşteri projesi; bağ kablolamadadır (siparişler projeleri ithal edemez).
export {
  musteriSatisProjeleri, projeBagCozucusuKaydet, satisProjeleri, satisProjesiAc, satisProjesiAdiYaz, satisSiparisiniBagla, silinenTeklifProjeleriniArsivle,
} from './satis-projeleri.ts';
export type { ProjeBagCozucusu, SatisProjesi } from './satis-projeleri.ts';
