// Modülün sorgu girişi: sorgular alana göre sorgular/<alan>/sorgular.ts dosyalarındadır (SQL yalnız sorgular.ts adlı dosyada durur).
// Servis, disari.ts ve öteki modül dosyaları yalnız bu dosyayı ithal eder; alt dosyalar birbirini ithal edebilir, bu dosyayı ithal etmez.
export {
  type EmirSatiri, type KayitSatiri, birlesmeHedefleri, surebilecekEmirler, emirleriGetir, yeniKapananEmirleriGetir, type BitenSuzgeci, bitenEmirSay, bitenEmirleriGetir,
  emirBul, emirKilitle, smartesKilitliMi, smartesYazarIsareti, bagsizAdimlar, devreyeEmirleri, adimaSmartesBagla, smartesBagliAdimlar, smartesKaynakliEmirIdleri, smartesYonetilenEmirIdleri, acikSmartesEmriVarMi, emirEkle, baslamayiYaz, bitisiYaz, iptaliYaz, anAl, elleSayimVar, emrinSonAni, adiminSonAni, baslamayiOneCek, baslatmaKaydiVarMi, kayitEkle, adimCalismaSahibi, type SayimYazisi, sayimEkle,
  ilkParcaOnaysiz, type KararGrubu, type KararBekleyenSatir, kararBekleyenSatirlari, kararSatirlariEkle, bitmisSaglamaEkle, kararSayaclariGetir, kararBekleyenBitmisEmirleriGetir,
  adimKararSayaclariGetir, olayDuzeltmesiEkle, olayEkle, type SayacSatiri, type OlaySatiri, sayaclariGetir, islenenAdetleriGetir, kurulumOlaylariGetir, hurdaToplamlariGetir, kartliEmirHurdalari,
  sonHurdaNedeni, sonOlaylariGetir, ayarVarMi, type SureOlaySatiri, isEmriOlaylari, type SureSayimSatiri, isEmriSayimlari, kayitlariGetir,
  malzemeKartiIzleri, kartEmirKullanimi, adimSayimKartlari,
} from './sorgular/emir/sorgular.ts';
export {
  type BekletmeYazisi, bekletmeOlayiEkle, type BekletmeSatiri, aktifBekletmeler, type BekletmeOlaySatiri, bekletmeOlaylari,
  type AcikBekletmeOlayi, acikBekletmeOlaylari,
} from './sorgular/bekletme/sorgular.ts';
export {
  type AdimSatiri, adimEkle, adimlariGetir, isEmriMaddeleri, adimEmirdeVarMi, adimOlayiEkle, adimKanitiEkle, type NotAnahtari, notAnahtari, isEmriOperasyonlari, adimNotuEkle, type AdimNotuSatiri,
  adimNotlari, atlananAdimlar, talimatAtlamaEkle, type TalimatAtlamaSatiri, talimatAtlamalari,
} from './sorgular/adim/sorgular.ts';
export {
  type KuralGecisiEylemi, type KuralGecisiKipi, type KuralGecisiYazisi, kuralGecisiEkle, fasonGidisOnaylari, type KuralGecisiSatiri, kuralGecisleriGetir, alismaIziVarMi, alismaGecisleriGetir, type AlismaGecisiOkumasi, sonYediGunGecisSayisi,
  uretimAkisiKuralGecisleri, type KuralGecisiAkisSatiri,
} from './sorgular/kural-gecisi/sorgular.ts';
export {
  type UstEmirSatiri, ustEmirler, adimliOzetGruplari, bitenUstEmirSay, bitenUstEmirler, ustEmirBul, ustEmirlerBul, type UstEmirYazisi, ustEmirEkle, besleyenEmirler,
  type DugumSatiri, dugumleriGetir, zincirDugumleriGetir, emrinPatlatmasi, emirNoVarMi, emirIdleri, kolSayisi, planaAlYaz, adetYaz, dagitimYaz, ustKaydinPartileri, ustKaydiKapanisYaz, partisiBaslamisUstKayitlar, type AltPartiSatiri, altPartilerGetir,
  kontrolListesiGetir, ustIptalYaz, hataliKoluIptalYaz, birlesenPartiyiKapat, kolKatildi, parcaKolunuMamuleCevir, adimdaKatilmisKollar, vazgecilenKollar, adetEkle, birlesmePlaniYaz, bolunmeSiralariniYaz, kollariKilitle, birlesmePlaniKaldir, emirSurumunuArtir, surumArtir, type BirlesenKolSatiri,
  birlesenKollarGetir, emirlereBirlesenKollar, birlesmisKolKimlikleri, birlesmeBaglari, birlesmisKollar, katildigiEmirler, ustEmirVarMi, planBilgisiYaz, teslimBagla, bagliTeslimleriKaydir, takvimTeslimleriniKaydir, takvimBagla, emrinTakvimSatiri, emirSiparisBaglari, emreBagliTakvimSatirlari, satirlarinEmirleri, terminKararlari, terminKarariYaz, teslimYaz, teslimElleYaz, type SatirEmriSatiri, oncelikYaz, oncelikDegisimiEkle, adetDegisimiEkle, adetDegisimleri, isEmrininUstEmriniPaylas, type AdetDegisimiSatiri, emirTuruYaz, parcaRevizyonuYaz, turDegisimiEkle, emirIstasyonuYaz, emirKaynakRevizyonuYaz, sonrakiIsEmrineGec,
  fasonlaBitir, emirDurumlariGetir, ihtiyaciBitenEmirleriGetir, siparisSatiriEmirleriGetir, satirlarinEmirTakvimleriGetir, satirlarinAcikAdetleri, emirNolariGetir, type EtkilenenEmirSatiri, malzemelerinAcikEmirleriGetir, type KonfigurasyonEmriSatiri, malzemeninSonEmirleriGetir,
} from './sorgular/ust-emir/sorgular.ts';
// 4677: ayrı satırda; uzun ithal listesi her trende çakışmasın.
export { kararZincirleri } from './sorgular/bekletme/sorgular.ts';
export { malzemelerinAcikEmirleriniKilitle } from './sorgular/ust-emir/sorgular.ts';
export { type AcikSmartesAdimi, acikSmartesAdimlari, emrinSmartesSatirlari, smartesEmriKapandiMi, uretimIziVarMi } from './sorgular/emir/sorgular.ts';
export { bekleyenIsEmriIceriginiYaz } from './sorgular/is-emri/sorgular.ts';
export { emirAlanlariYaz, emirleriUstleriyleKilitle, ustleriPaylas } from './sorgular/ust-emir/sorgular.ts';
// 4477: ayrı satırda; uzun ithal listesi her trende çakışmasın.
export { gkkKabulAdediYaz, stogaYansiyanlariGetir, stogaYansiyanYaz, adimSonSaglamSayimi, adimSonSayimIstasyonu, bolunmusMu } from './sorgular/is-emri/sorgular.ts';
// 4298: ayrı satırda; uzun ithal listesi her trende çakışmasın.
export { kontrolModeliGetir, kontrolModelleriGetir, parcaKollariGetir, type ParcaKoluSatiri } from './sorgular/ust-emir/sorgular.ts';
export { satirlarinGelirAdetleri, satirlarinGelirEmirleri, satirlarinGelirTelafileri } from './sorgular/ust-emir/sorgular.ts';
export { parcaninEmirleri, ustKayitlarinPartileri, ustKayitAtalariGetir } from './sorgular/ust-emir/sorgular.ts';
// 4944: ayrı satırda; uzun ithal listesi her trende çakışmasın.
export { bilesenIzleriniGetir, malzemelerinUretimIzleriniGetir, type UretimIziSatiri } from './sorgular/ust-emir/sorgular.ts';
export { planAcikEmirleri, yeniBitenEmirleriGetir } from './sorgular/ust-emir/sorgular.ts';
export { emirdeKalanHataliAdetleri } from './sorgular/kapanis/sorgular.ts';
export { gidisNetAdedi, acikFasonGidisleri, fasonHareketiIslemi, acikFasonAdimlari, fasonDonusIslemleri } from './sorgular/is-emri/sorgular.ts';
export { kokunTelafileri, telafiDonenFasonlari, telafiKoku, telafiSayimi, type TelafiEmriSatiri, type TelafiSayimi } from './sorgular/telafi/sorgular.ts';
export {
  type IsEmriSatiri, isEmirleriGetir, isEmirleriBul, isEmriBul, isEmriAyrimBilgileri, isEmriVarliklari, type AcikIsEmri, acikIsEmirleri, acikIsEmri, type PlanEmriBilgisi,
  planlanacakIsEmirleriGetir, type DisIsliEmir, disIsliEmirler, type IsEmriYazisi, isEmriEkle, onculleriSil, onculleriYaz, isaretliListeVar, bekleyenIsEmriniGuncelle, bekleyenIsEmriniSil, bekleyenIsEmrininAdiminiSil,
  isEmriEkAciklamasiYaz, isEmriSirasiYaz, adayEkle, bilesenEkle, type BilesenIkamesi, type IkameKarti, bilesenIkameleri, ikameAdayBilesenleri, bilesenIkamesiYaz, bilesenIkamesiKaldir, emirSurumuArttir, type AdaySatiri, adaylariGetir, bilesenleriGetir, tekrarlarinAsillari, hataliAdimlarinAsilOpNosu, isEmriKaynagiYaz, adaySil,
  type UretimYeriYazisi, uretimYeriYaz, type UretimYeriDegisimiSatiri, uretimYeriDegisimleriGetir, uretimYeriDegisimiEkle, fasonFirmasiniBosalt, kisiAdimiIstasyonunuYaz,
  isEmriBaslat, isEmriBitir, bosAdimiBitir, emrinSurenIsEmirleriniIptalEt, acikKontrolAdimlari, acikDisKontrolAdimlari, type FasonHareketiSatiri, fasonHareketleriGetir, fasonAktarimiEkle, fasonIsEmirleri, type FasonIsEmri, fasonHareketiBul, fasonHareketiEkle,
  fasonFazlaBildirimiEkle, fasonFazlaBildirimleri, fasonFazlaKabulleriEkle, fasonFazlaKayitlari, type FasonFazlaKaydi,
} from './sorgular/is-emri/sorgular.ts';
export {
  type ArsivSatiri, arsivSatiri, type OzetSatiri, ozetGetir, gunlukUretimGetir, durusSureleriGetir, hurdaNedeniAdetleriGetir, istasyonlarinAcikIsleriGetir, type IstasyonAcikIsi, bitenEmirler, istasyonDurusSureleri, type AcikDurusSatiri, acikDuruslar, plansizDurusAraliklari,
  calismayaGecisAnlari, malzemeninEmirSayisi, type KullanimSatiri, acikKullanimlar, araliktakiKullanimlar, yeriKilitle, elleKatiliminiKapat, adimdaAcikCalismaVarMi, acikMakineleriGetir, isEmriMakineleriGetir, kullanimBul, emrinAcikKullanimSayisi, kullanimAc, girisKullanimlari, kullanimlariSifirla,
  type MakineDurusSatiri, makineDuruslariGetir, emrinKullanimlariniKapat, kullanimKapat, sonKapananMakineler, adiminAcikKullanimlari, smartesKullanimlari, tezgahsizAraliklarGetir, makinedenAyrilmisMi, adimdaAcikKatilimVar, araliktakiTerminalIsi, donebilecekIsler, type CalisilanMakine, calisilanMakineleriGetir, type KatilimSatiri, katilimlarGetir, sonKatilim, katilimAc, adimaKatildiMi, katilimKapat,
  katilimAyrildi, emrinKatilimlariniKapat,
} from './sorgular/kullanim/sorgular.ts';
export {
  type SayimKirilimi, aralikAdetleriGetir, gunlukAralikAdetleriGetir, katilimSureleriGetir, makineSureleriGetir, makineKullanimAraliklariGetir,
  type MakineIsAraligiSatiri, makineIsAraliklariGetir,
  type IstasyonSayimAniSatiri, istasyonSayimAnlariGetir, type MakineSayimAniSatiri, makineSayimAnlariGetir, sonGirisleriGetir, type SonSaglamSatiri, sonSaglamGirisleriGetir, type CalisanIsEmriSatiri, calisanIsEmirleriGetir, type SonOlaySatiri,
  sonOlaylarGetir, kisininAcikIstasyonu, type KisiAcikIsSatiri, kisininAcikIsleriGetir, type KisiIsEmriSatiri, kisininIsEmirleriGetir,
  kisininGunlukIsEmirleriGetir, kisininHurdalariGetir, standartSureleriGetir, isEmriPlanBilgileriGetir, type IsEmriZamanSatiri, isEmriZamanlariGetir,
  type HedefAdimiSatiri, hedefAdimlariGetir, isEmriMakineAdetleriGetir,
  kisiSaglamlariGetir, makineSaglamlariGetir, adiminAcikMakineleri,
  type MakinedekiIsSatiri, makinelerdekiIslerGetir, type MakineIsDurumu, makineIsDurumlariGetir,
} from './sorgular/sureler/sorgular.ts';
export {
  type AkisEmirSatiri, type AkisIsEmriSatiri, type AkisOlaySatiri, type AkisSayimSatiri, type AkisFasonSatiri, akisEmriGetir, akisIsEmirleriGetir,
  akisOlaylariGetir, akisSayimlariGetir, akisFasonGetir, fasondakiAdetler, type AdimUretimSatiri, adimUretimSatiriGetir, katildigiYerdeIsYok, zincirAdimlariGetir,
  type AkisKullanimSatiri, gunluBaslamalariGetir, akisKullanimlariGetir,
  adimGirdileriGetir, tasinanGirdiGetir, type BitenIsEmriSatiri, bitenIsEmirleriGetir, type FasonGecmisSatiri, fasonGecmisiGetir, type ProjeIsEmriSatiri,
  projeninIsEmirleriGetir, isEmriSureleriGetir, type MuafiyetSatiri, muafiyetler, emirlerinMuafiyetleri, muafiyetEkle, kartSayimlariGetir, type AdimSayaci, adimSayaclariGetir, andanOnceSayimVarMi,
  adimSonOlayi, emirIstasyonunuYaz, type AdimDurumSatiri, adimDurumlariGetir, type AsimSatiri, asimlarGetir, type TakvimEmirSatiri, takvimEmirSatirlari,
  type IsEmriDugumu, isEmriDugumleri, adimUretimSatirlariGetir, adimGirdileriTopluGetir, tasinanGirdileriGetir,
} from './sorgular/akis/sorgular.ts';
export {
  type HataliKaydiSatiri, type HataliKaydiYazisi, hataliKaydiEkle, hataliKaydiAzalt, type HataliPayi, hataliPaylari, hataliKaydiBul, HATALI_LISTE_SINIRI, adimlarinHataliAdetleri, adimdanKolaAyrilanlar, hataliKayitlariGetir, type HataliKararSatiri, hataliKararlariGetir, type BenzerHata, hataliBenzerleriGetir, hataliKaydiDurumuKilitle,
  hataliKarariYaz, acikKaliteAdimiMi, acikKaliteAdimlari, reworkAdimiKaydi, type KapanisSatiri, kapanisBul, kapanisAc, kapanisOnayYaz, kapanisTamamla, kapanisOnaylariniDusur,
  kapanisSurumuArtir, kapanisGeriAc, type KapanisMuafiyetSatiri, kapanisMuafiyetleri, kapanisMuafiyetiEkle, type KapanisDefterSatiri, kapanisDefteri,
  kapanisDefterineYaz, type KapanisEmirSatiri, kapanisEmriBul, acikKapanislar, tamamKapanisSay, tamamKapanislar, acikKolSayilari, kararsizHataliSayilari, emirlerinKapanisMuafiyetleri, saglamsizBitir,
  type KapanisDurumSatiri, kapanisDurumlari, listeTarihleri, hataliKayitSayilari, hataliAdimAdetleri, sonHataliKaydi, hataliKaydiIptalYaz, koldaIzVar, kararAdimininHatalisi, ayrildigiKardesKol, kardeseAyrilanHatalilar, parcaninUgramadigiAdimlar,
} from './sorgular/kapanis/sorgular.ts';
export {
  type ElleStatuSatiri, type HazirlikOnaySatiri, elleStatuDefteri, elleStatuEkle, hazirlikOnayDefteri, hazirlikOnayiEkle, isEmriKilitle,
  type ListeSatiri, listeSatirlari, elleMaddeSayilari, isEmriTalimatSayilari, listeOlayiEkle, listeMaddesiEkle, listeFotoKaydi,
  type SonDurumSatiri, sonDurumlar, sonDurumGecmisi, sonDurumEkle, emirlerinSonHareketi,
} from './sorgular/adim-durumu/sorgular.ts';
export {
  type SiparisEmriSatiri, besleyenAcikEmirler, kalemlerinEmirleriniKilitle, hazirligiTamamlananEmirler, siparisEmirleri, siparisEmirleriKilitle, acilisKaynagiYaz, kalemdenCoz, kalemeBagla, type RotaBekleyenEmir, rotaBekleyenEmirler,
} from './sorgular/siparis-acilisi/sorgular.ts';
export {
  type HazirlikMaddeSatiri, hazirlikMaddeSatirlari, hazirlikMaddesiYaz, hazirlikMaddesiEtkiYaz, ozelMaddeNo, ozelMaddeEkle,
} from './sorgular/hazirlik-maddesi/sorgular.ts';
export {
  type SablonSurumSatiri, type SablonSatirSatiri, etkinSurumler, surumSatirlari, turuKilitle, sonSurum, surumEkle, satirEkle, type OzelFarkSatiri, ozelFarklar, ozelEkle,
} from './sorgular/hazirlik-sablonu/sorgular.ts';
export {
  type KartsizIzinKayitDurumu, type KartsizIzinSatiri, kartsizIzinGetir, acikKartsizIzin, bekleyenKartsizIzniIptalEt, kartsizIzinEkle, kartsizIzinKarariYaz,
  kartsizIzniIptalEt, kartsizIzniKullan, simdi as kartsizIzinAni,
} from './sorgular/kartsiz-izin/sorgular.ts';
export { type IkameSatiri, emrinIkameSatirlari, dayananIkameler, setinIkameleri, bilesenOperasyonTipleri, kurumGunu } from './sorgular/ikame/sorgular.ts';
// 4498 D1: ayrı satırda; uzun ithal listesi her trende çakışmasın.
export { type AcikEmirCiktisi, type AcikEmirCizimi, type CiktiAdimi, type DagitimUyesi, acikEmirCiktilariGetir, acikEmirCizimleriniGetir, ciktiAdimlariGetir, dagitimAgaclariGetir, katilacakKollariGetir } from './sorgular/ust-emir/sorgular.ts';

// 4612 a: silinen teklifin projesinin arşiv kararı.
export { projeyeBagliEmirVarMi } from './sorgular/emir/sorgular.ts';

// 4620 D7a: lotun son biten adımı.
export { kararNakliEkle, type LotSonAdimiHam, lotlarinSonAdimi, adimdakiLotSayimlari, lotSayimlari } from './sorgular/lot/sorgular.ts';
// 4695: bitişi geri alma.
export { bitisGeriAlmaEkle, isEmriniYenidenAc, sonBitirmeKaydi } from './sorgular/is-emri/sorgular.ts';
export { acikTelafi, ustKaydiYenidenAc, yenidenBaslat } from './sorgular/ust-emir/sorgular.ts';
export {
  type AdimYonetimi, adimYonetimi, adimYonetimleri, calismaDevriYaz, calismaSahibiYaz, coreYonetimindeAc, kisininYonettikleri, type DevralmaAdimi, devralmaAdimlari, type DevralmaEmri, devralmaEmri, devralinanSayimlari, type DevralinanSmartesAdimi, devralinanSmartesAdimlari, type SmartesSayimi, type YonetimAdimi, type YonetimIzi,
  yonetimIzi, type YonetimKaydi, yonetimiYaz, yonetimKaydiYaz,
} from './sorgular/smartes-devralma/sorgular.ts';
export { esitlemeAniYaz, type EmirBagi, type KopmaAdimi, type KopmaIzi, kopmaIzleri, type KopmaKaydi, kopmaYaz, type KopmaZinciri, kopmaZinciri, smartesBaglariniSok, yerineAcilanEmir } from './sorgular/smartes-kopma/sorgular.ts';
