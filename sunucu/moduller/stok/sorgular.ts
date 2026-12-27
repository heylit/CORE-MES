// Modülün sorgu girişi: sorgular alana göre sorgular/<alan>/sorgular.ts dosyalarındadır (SQL yalnız sorgular.ts adlı dosyada durur).
// Servis, disari.ts ve öteki modül dosyaları yalnız bu dosyayı ithal eder; alt dosyalar birbirini ithal edebilir, bu dosyayı ithal etmez.
export {
  type DepoSatiri, type KonumSatiri, type RafSatiri, type BakiyeHam, type HareketHam, type PartiHam, type MalKabulHam, depolar, depoKimligi, depoVarMi,
  konumBul, konumKoduyla, type KonumSuzgeci, KONUM_SIRALAMASI, konumSay, konumlar, konumAc, konumGuncelle, konumPasifYap, konumAcikIsleri, baskaKarantinaVarMi, konumAcikKilitle, konumSayildi, haritaDepolari,
  depoAktifligi, depoAmbari, depoAmbariYaz, ambariDegisecekBakiye, depoAmbarFisiSayisi, haritaDeposuAc, haritaKonumlari, kabulAlaninaBagla, kabulBaginiCoz, zeminKonumlari, kareKonumlari, kareKonumuBul, kareKonumuAc, kareKonumuAktif, kareMerkeziYaz, haritaBagSayilari, haritasizKonumlar, gozStoklari,
  tumKonumKodlari, konumKodTekliginiErtele, haritaKonumuYenidenBagla, rafKodGecisiVarMi, rafKodGecisiYaz, rafKodGecisi, rafKodGecisiDegisenleri, rafKodGecisiBasildi, type RafKodGecisiSatiri, haritaKonumuAc, haritaKonumuGuncelle, haritaKonumuTuru, haritaKonumlariniKapat, type KonumKodu, kodDurumlari, konumVarMi, rafBul,
  type RafSuzgeci, RAF_SIRALAMASI, rafSay, raflar, type RafAlanlari, rafAc, rafGuncelle, rafPasifYap, rafVarMi, gozKodlariniYenile, gozleriYaz,
  fazlaGozleriKapat, rafGozleriniKapat, type GozHam, rafinGozleri, type KonumMalzemesiHam, type KonumMalzemesiSuzgeci,
  KONUM_MALZEMESI_SIRALAMASI, konumMalzemesiSay, konumMalzemeleri, konumIlkMalzemeleri, type LogoEsliDepoMiktari, logoEsliDepoMiktarlari, etkinAmbarNo,
  type GozMalzemesiHam, gozMalzemeleri, haritaStokluMalzemeleri, type GozSilmeEngeli, gozSilmeEngelleri,
} from './sorgular/depo/sorgular.ts';
export {
  bakiyeKilitle, dogrudanSevkMi, partileriBul, partininBakiyeleri, partininKarantinaBakiyeleri, partilerinRedBakiyeleri, karantinaOncesiKonumu, karantinaDisiKonumlar,
  partilerinRedGirisleri, partilerinSayimdaBulunanRedi, hareketPartileri, type BakiyeAnahtari, bakiyeleriKilitle, parcaSatirlariniKilitle, lotSatirlariniKilitle, bakiyeOku, konumBakiyeleri, malzemeBakiyeleri, malzemelerinBakiyeleri, lotsuzHalliMalzemeler, serbestBakiyeler, serbestBakiyelerToplu, gozdenAyrilanlar, konumunLotsuzEksiliMalzemeleri, kaliteSatirlariniKilitle,
  gozdekiPartiler, type BakiyeYeni, bakiyeEkle, bakiyeGuncelle, bakiyeSil, konumaGelisYenile, partiBul, lotNoylaParti, lotBakiyeleri, type LotEtiketiHam, malKabulLotEtiketleri,
  partiLotEtiketi, type MalzemeEtiketiHam, type MalzemeEtiketiKaynagi, malzemeEtiketleri, type PartiAnahtari, emirPartisiBul, partiAc, refakatCiktiPartisiBul, refakatCiktiPartisiAc, refakatStokPartileri, lotlarinKendiPartileri, partiKaynagi,
  refakatUretimiVar, lotNoVarMi, type PartiSuzgeci, PARTI_SIRALAMASI, partiSay, partiler, type HareketYeni, hareketYaz, akisAyarla, hareketBul,
  type HareketSuzgeci, suzgecVarMi, HAREKET_SIRALAMASI, hareketSay, hareketler, partiSonKullanma, partiSonKullanmaKilitle, partiSonKullanmaYaz,
  partiSonKullanmaDuzelt, partiMalzemesi, kartSktOzetleri, bakiyeKimlikle, type KabuldekiLotHam, kabuldekiLotlar, bakiyeGetirenleri,
} from './sorgular/bakiye/sorgular.ts';
export {
  type MalzemeStokHam, type MalzemeSuzgeci, MALZEME_SIRALAMASI, malzemeSay, malzemeStoklari, kartStoklari, malzemeStoku, type AyarHam, malzemeAyari,
  malzemeAmbalajlari, type AyarAlanlari, ayarAc, ayarGuncelle, konumAktifMi, kartBilgisiSay, kartBilgileri, ayarVarMi, ambalajlariYaz, type BelgeTablosu,
  belgeNoVarMi, type GirisKontroluHam, girisKontroluSatirlari, girisKontroluBekleyenToplamlari, disaridakiNetler, emirlerinSerbestHareketleri, malKabulAc, malKabulBul, satirinMalKabulu, malKabulSatiriYaz, type MalKabulSatirHam, malKabulSatirlari, type LotHedefiHam, enBuyukKabuller, lotHedefleri, type SiparisBagiHam, kabulSiparisBaglari, kabulSatirlarininBelgeleri,
  type MalKabulSuzgeci, MAL_KABUL_SIRALAMASI, malKabulSay, malKabuller, gozAdaylari, konumunRafOlcusu, stokluMalzemeToplamlari, degerGrubuMalzemeToplamlari,
  type AySonuToplami, aySonuMalzemeToplamlari, type DegerlemeAlisOlayiHam, degerlemeAlisOlaylari, panelSayilari, gunlukHareketler, kritikMalzemeler,
  malzemeKartiIzleri, kartStokHareketiSayisi, aylikTuketim, tuketimTarihleri, emirsizCikislar,
} from './sorgular/malzeme/sorgular.ts';
export {
  artanHareketleri, type ArtanHareketiHam, type ArtanYeri, halliSatirlar, halliEksiliMalzemeler, type ArtanSatirHam, artanDevriYaz, artanDevriBul, sonArtanDevirleri, type DevirHam,
  type ArtanIstegiHam, artanIstegiAc, emirlerinAcikArtanIstekleri, malzemelerinAcikArtanIstekleri, artanIstegiKapat,
} from './sorgular/artan/sorgular.ts';
export {
  iadeninAsilLotu, iadeSatirlari, type IadeLotuHam, type IadeSatiriHam, type IadeSevkiHam, lotEldekileri, lotunIadeleri, malzemeninSevkCikislari, partilerinIadeSatirlari, sevkCikislariBul,
  sevkCikislariniKilitle, sevkinIadeNolari,
} from './sorgular/iade/sorgular.ts';
export {
  isKutusuSayilari, stokMiktarlari, stoguOlanMalzemeler, malzemeToplamlari, serbestRevizyonBakiyeleri, dusukStokSayisi, emirlerinNetSarfi, emirlerinSarfCikislari, emirlerinZincirdekiMiktari, sonBitisteKalkanAyrilan, emirlerinHamdanCekileni, emirlerinKapanistaBirakilani, statuluStoklar, statuSonHareketleri, emrinStatuAkisi, emirlerinFisHareketleri, emrinPartileri, type AkisHareketi,
  emirlerinHammaddeLotlari, emirlerinUretimLotNolari,
  emrinAkisHareketleri, refakatCiktiPartiIdleri, type KartTeslimi, kartTeslimleri, type EmirTeslimSatiri, emirTeslimleri, type EmirIstekSatiri,
  emirIstekleri, emirlerinTeslimAlinani, emrinNetTeslimi, emirlerinSonRezerveFisi, type EmirHammaddesi, emrinHammaddeGirisleri, sonHareketId, partiGirisZamanlari, partiKaynaklari, partiKimlikleri, sonPartiler, emirTamamlamaKilidi, emirUretimGirisi, emirlerinUretimGirisi, konumKodlari, bakiyeDefterFarki,
  type EmirHareketiHam, emrinHareketleri, type EmirRezerveKaydi, emrinRezerveKayitlari, emrinRezerveToplamlari, emrinRezerveSatirlari, emirRezerveIstegiSil,
} from './sorgular/emir/sorgular.ts';
export {
  type SepetHam, sepetSatirlari, sepeteEkle, sepetSatirinaEkle, type ArabaHam, arabadakiler, sepetSatiriSahibi, sepetSatiriniDevret, baskasininSonradanGonderdigi, type IstekReddiHam, sonRedler, acikIstekler, lotunGozdekiSerbesti, sepetMiktari, sepettenSil, sepetSatirinaKartBagla, sepetiBosalt, fisAc, fisSatiriYaz, type FisHam, fisBul, FIS_SIRALAMASI, fisSay,
  fisler, fisinHareketleri, toplamaAc, toplamaKalemiYaz, toplamaAdimiYaz, konumRotaBilgisi, type ToplamaHam, toplamaBul, TOPLAMA_SIRALAMASI, toplamaSay,
  toplamalar, toplamaKalemleri, type AdimHam, toplamaAdimlari, adimBul, adimToplandi, toplamaSurumu, toplamaKapat, toplamaVarMi, toplamaHedefiYaz,
  konumIstasyonu, toplamaHedefi, toplamaIstegiBagla, toplamaIstekBaglariniSil, toplamaIstekBaginiSil, type IstekHam, toplamaIstekleri, yoldaTeslimleri,
  yoldaTeslimVarMi, istegeTeslimler, istekAc, emrinAcikIstekleri, emrinYoldakiTeslimlerineYaz, istekBul, istekleriKoktan, istekleriKaynaktan,
  ISTEK_SIRALAMASI, istekSay, istekler, istekGecir, acikIstekSayisi, teslimBekleyenIstekSayisi, depoyaGelenTeslimSayisi, type StokYokIstegiHam,
  stokYokIstekleri, istekVarMi, istasyondanIstenenler, istekReddet, isteklerim, istekleriKoklerden,
} from './sorgular/toplama/sorgular.ts';
export {
  istasyonKonumlari, istasyonKonumu, konumaSonGirisler, istasyonKonumuAc, teslimUclari, turdekiAktifKonumlar, istekStoklari, depodakiKararBekleyen, type TeslimHam, teslimAc, teslimBul, teslimKaynaktan, teslimNoyla, sonrakiTeslim, emrinTeslimZinciri,
  adiGecenKonumlar, teslimDepoKonumlari, haritaKabulKonumu, ilkKabulKonumu, ilkKarantinaKonumu, suresiDolanTeslimler, kaynagindaKalanTeslimler, teslimAraAlanlari, konumdakiPartiler,
  konumdakiPartiMiktarlari, teslimVarMi, type IstasyondanCikanTeslim, type IstasyonEmirTeslimi, istasyonlaraYoldaki, type YoldakiGirdi, yoldakiGirdiler, istasyonlardanEmirTeslimleri, yoldakiGelenler, okutarakAlinanlar, itirazYaz, iadeBagla, gonderdiklerim, type SonIslemHam, sonIslemlerim, teslimKapat, teslimeNotYaz, yoldaAyrilan,
  konumdakiYoldaAyrilanlar, konumlardakiYoldaAyrilanlar, baskaSepetlerdekiler, rafKoduyla, hareketinTeslimi, type DonenHam, teslimdenDonen, satirdanDonen, cikisYerineGonderilen, elleCikisKapanislari, satirdanSayanlar, teslimGeriAlindi, yoldakiTeslimSayisi, type YerlesimHam, yerlesim,
  depoBul, depoAdiYaz, yerlesimGuncelle, yerlesimVarMi, rafYeriYaz, type YerlesimRafHam, yerlesimRaflari, gozleriYenidenNumarala, kodDenetiminiErtele,
  kodDenetiminiAc, konumAra, rafAra, partiAra, type PartiKaydi, partiKayitAra, type KonumKaydi, konumKayitAra, sayimBekleyenGozler, siparisIrsaliyeleri, type EtiketTeslimiHam, etiketTeslimleri, konumdanEmirTeslimleri, konumdanEmirTeslimListesi,
} from './sorgular/teslim/sorgular.ts';
export {
  type SayimGirisi, sayimGirisSatirlari,
  istasyondakiEmirBakiyeleri, kabuldekiEmirBakiyeleri, emrinKabuldekiNeti, emrinKararBekleyeni, emirlerinFasonParcalari, alinabilirDonenler, alinmisDonenler, istasyonaGelenler, donenAkislari, sayimGirisleri, sayimGirisliPartiler, DONEN_ALINDI, DONEN_GERI, konumFirmasi, konumdakiParcaBakiyeleri, emrinDepodakiKonumlari, netStatuDonusumleri, konumdanTeslimEdilen, geriAlinmamisUretimGirisleri, firmaKonumu, firmaFasonKonumlari,
  firmaKonumuAc, firmadakiEmirler, emrinSevkBakiyeleri, emirlerinSevkBakiyeleri, emirlerinSevkHalleri, sevkHareketiLotlari, geriAlinmamisSevkAdedi, geriAlinmamisSevkAdetleri, geriAlinmamisSevkHareketleri, malzemeninSevkBakiyeleri, emirlerinDuranParcalari, emirlerdenCikan, kapananFasonaTasinan, konumaGelenEmirler, sevkiyatAlanindakiler, geriAlinmamisEmirsizSevkHareketleri, uretimGirdiKaynaklari, kartPartiKaynaklari, gozdekiKullanilamazKalite, geriAlinmamisFasonGonderimi,
  konumKaliteToplamlari, kaliteBekleyenIstasyonKonumu, kaliteBakiyeleri, kaliteNetleri, kaliteTasimalari, emirlerinEksiIstasyonlari, statulerinIstasyonlari, emirlerinIstasyonNetleri, emrinKonumdakiNeti, emrinStatuCevirmeleri, emrinEksiCevirmesi, emrinNetCevirmeleri, statudekiEmirPaylari, type GeriAlinacakCikis, geriAlinmamisSarflar, emrinStatusuzSarfi, emrinHavuzAkisi, emirlerinElleAkisi, emirlerinStatuNeti,
  lotSatiriHareketleri,
  lotSatirininEmirleri,
  geriAlinmamisHurdaCikislari, type RezerveSatiri, rezerveKilidi, rezerveArtir, rezerveAzalt, emrinStatudenTukettigi, emrinStatudenIlerlettigi, eksiliStatuAyrilani, rezerveler, tumRezerveler, statuToplami, emrinRezerveleriniSil,
  emirRezerveIstegiYaz, rezerveIsteyenEmirler, emrinNetSarfi, rezerveKaydiYaz, fasonaTasinan, sartliDonenToplami, fasonGidisKaynaklari, FASON_GONDERIMI, FASON_GIDIS_DUZELTMESI, etiketsizGidisTasimasiVar, type GidisLotu, fasonGidisLotlari, konumlardakiKart, type GirdiKaynagiAnahtari, uretimGirdiKaynaklariToplu, saltOkunurMu,
} from './sorgular/uretim/sorgular.ts';
export { type EmirParcaYeri, emirlerinParcaYerleri, HURDA_ACIKLAMASI, type UrunFiresi, URETIM_SAYIMI, urunFireleri } from './sorgular/uretim/sorgular.ts';
export { emirlerinNetDegisimi, ertelenenKisitlariKos, sonHareketNo } from './sorgular/uretim/sorgular.ts';
export { type FirmadakiStok, firmalardakiStok } from './sorgular/uretim/sorgular.ts';
export { type AcikEksi, emirlerinAcikEksileri, type LotsuzCikis, type LotsuzUrun, birimLotsuzCikislari, emirlerinEksiMalzemeleri, emirlerinEksiYerleri, lotsuzSatirNetleri, satirdakiOtekiNetler, emrinGetirdigiYerler, ayrilmadanSonraGelenler, redSatiriNetleri, type RedSatiriNeti, kilitBeklemesiniSinirla, elleCikanlar, type ElleCikan, ileriGidenler, type IleriGidenIstegi, birimlerinLotsuzUrunleri, lotsuzKendiPaylari, konumdakiPartiHareketleri } from './sorgular/uretim/sorgular.ts';
export { birlikteKullanilamayan, emirlerinKullanilamayani, kullanilamayanYerler } from './sorgular/uretim/sorgular.ts';
export {
  emirlerinSarfLotlari, emirlerinPartileri, parcaninPartileri, partileriKullananEmirler, partilerinEmirleri, partininEmirleri, partininKartLotlari, sonUretilenPartiler, uretilenPartiler,
} from './sorgular/parti-izi/sorgular.ts';
export { emirlerinHareketiVarMi, koklerinLotReddi, kollarinAldigi, konumdakiEmirSerbesti, LOT_REDDI, LOT_REDDI_KALKTI, lotReddiKalanlari, lotReddiNetleri } from './sorgular/lot-reddi/sorgular.ts';
// 4638: ayrı satırda; uzun ithal listesi her trende çakışmasın.
export { type EmirSatirNeti, type PartiEmirNeti, type LotsuzNet, eksiliLotsuzNetler, onayliFazlaGiden, lotsuzYoldakiler, yerlerinOtekiSatirlari, emirlerinHamTuketimi, emirlerinSatirNetleri, emirlerinYerdekiNetleri, istasyonHamNetleri, istasyonHamOlaylari, emrinGelecekHammaddesi, istasyonHamSatirlari, emrinDepodakiPaylari, partininEmirNetleri, rezerveFisNoVarMi, type SartliHareketHam, sartliHareketler, yerdekiEmirNetleri } from './sorgular/uretim/sorgular.ts';
export {
  type RefakatPartisiHam, refakatPartisiBul, refakatPartileriBul, acikRefakatPartisi, refakatKartlariListe, emrinRefakatPartileri, emirlerinRefakatPartileri,
  istasyondaSatiriOlanKartlar, refakatPartisiAc, etkinRefakatPartisiBul, refakatBirlestir, altRefakatPartileri, birlesenRefakatPartileri,
  lotunRefakatPartileri, refakatSoyu, lotunKartlari, type RefakatCiktisiHam, refakatCiktilari, type RefakatSevkiHam, refakatSevkleri, refakatPartisiIptal, emrinAcikRefakatPartileriniKapat, teslimsizKartiKapat,
  refakatPartisiVarMi, acikIstisnaKarti, istisnaKartiAc, istisnaDusumuYaz, istisnaDusumuMu, istisnaDusumuTasi, type IstisnaDusumuHam, istisnaDusumleri,
  istisnaDusumuBagla, type LotBekleyenKartHam, lotBekleyenKartlar, refakatLotaBagla, lotunBaglamaBakiyeleri, refakatYoldakiTeslimleri,
  kartliYoldakiTeslimler, type KartSatiriHam, kartSatirlari, refakatBaslatmaYaz, emrinKartAdetleri, kollardakiAdetler, emrinMalKabulLotlari,
  baslatmaPartileri, konumdakiPartiliKartlar, konumaLotsuzGelenKartlar, emrinKartsizPartisiKonumda,
} from './sorgular/refakat/sorgular.ts';
export {
  emirFisleriniAc, emirFisiDegisti, type MalzemeFisiHam, MALZEME_FISI_SIRALAMASI, type MalzemeFisiSuzgeci, malzemeFisiSay, islenmemisFisler, malzemeFisleri,
  malzemeFisiKimlikleri, malzemeFisleriBul, type BelgeKaynagi, type ListeFisiAnahtari, LISTE_FISI_SIRALAMASI, listeFisiSay, listeFisleri, malzemeninBelgeleri, type BelgeHam,
  teslimFisleriBul, toplamalarBul, hareketFisleriBul, belgeNoBul, malKabullerBul, emirlerinMalzemeFisleri, degisenMalzemeFisleri, type MalzemeFisiSatirHam,
  malzemeFisiSatirlari, malzemeFisininHareketleri, gonderimIstegiYaz, gonderimIstegiKapat, type DevreyeFisiHam, devreyeFisleriBul, devreyeFisleriKilitle, almaninDevreyeFisleri, emrinDevreyeFisleri, malzemeFisiVarMi, type KaliteEtiketiHam, kaliteEtiketleri,
} from './sorgular/malzeme-fisi/sorgular.ts';
export {
  gozdeBaskaDurumVar, sayarkenDegistiMi, gozunSatirlariniKilitle, sonHareketKimligi, sonrakiKaliteKarariVarMi, type LotSayimHareketi, lotlarinSayimHareketleri, type LotKararliBakiyesi,
  lotlarinKararliBakiyeleri, farklarinYoldakisi, satirdaEksisiOlanlar, parcaninBekleyenTeslimiVarMi, parcaninBaskaYeri,
} from './sorgular/sayim/sorgular.ts';
export {
  konumunSayimEsigi, type SayimFarkiYeni, sayimFarkiEkle, type SayimFarkiHam, sayimFarklari, sayimFarkiBul, sayimFarkiVarMi, bekleyenSayimFarkiSayisi, kisininBekleyenSayimFarkiSayisi,
  sayimFarkiKarar, sayimEsikleri, sayimEsigiYaz, type PartiBakiyesi, malzemePartiBakiyeleri, sonDefterKarsilastirmasi, defterKarsilastirmaZamaniMi, defterKarsilastirmaTazeMi, defterKarsilastirmaKilidi, stokSatiriSay,
  defterKarsilastir, type DefterFarkiHam, defterFarklari, defterFarkDokumu, type SifirlamaBakiyesiHam, sifirlamaBakiyeleri, bekleyenFarkAnahtarlari, bekleyenFarklar, acikAyirmaIstekleri,
  type SonDuzeltmeHam, sonDuzeltmeler, type SayimListesiHam, sayimListesiBakiyeleri,
} from './sorgular/sayim/sorgular.ts';
export {
  type SeriListeHam, type SeriSatirHam, seriAcikListeler, seriListe, seriListeKilitle, seriListeAc, seriSatirlari, seriSatirEkle, seriAdetYaz, seriSatirSil,
  seriIslendi, seriDegisti, seriListeKapat,
} from './sorgular/seri/sorgular.ts';
export {
  type MalKabulSatirSuzgeci, MAL_KABUL_SATIRI_SIRALAMASI, malKabulSatiriSay, type MalKabulListeSatiriHam, malKabulListeSatirlari, type LotYeriHam, lotYerleri,
  type MalKabulTaslakHam, malKabulTaslagiOku, malKabulTaslagiAc, malKabulTaslagiGuncelle, malKabulTaslagiSil, iadeMalKabulleri,
  type SiparisSatirKabuluHam, siparisSatirKabulleri, type FasonTeslimSatiri, fasonTeslimSatirlari, fasonIsiKabulZamanlari, fasonIsiKabulleri, type SiparisBagiBekleyenHam, siparisBagiBekleyenler, malKabulSatiriKilitle, siparisBagiYaz,
} from './sorgular/kabul/sorgular.ts';
export {
  type BaslangicKonumu, konumlarKodlarla, konumlarIdlerle, type BaslangicLotu, lotlarNoyla, gozBakiyeleri, tekrarBelgesi, baslangicKilidi, baslangicBelgesiAc,
  baslangicBilgisi, baslangicEksenleriniKilitle, type HareketGorenSatir, hareketGorenSatirlar, baslangicSayilari,
} from './sorgular/baslangic/sorgular.ts';

export {
  type KullanilabilirStokHam, kullanilabilirStoklar, type ArtikParcaHam, acikArtiklar, artikParcalar, artikParcaEkle, artikParcaKapat, artikParcaVarMi,
  type AyirmaKaynagiHam, acikAyirmaKaynaklari, ayirmaKilidi, ayirmaIstegiEkle, type AyirmaIstegiHam, ayirmaIstekleri, ayirmaIstegiKilitle, ayirmaIstegiIlerlet, ayirmaIstegiIptal,
  siparisAyirmaIstegiEkle, siparisAyirmalari, siparisSatiriAyirmalari, siparisSatiriAyirmalariOku, ayirmaMiktariYaz, ayirmaParcasiEkle,
} from './sorgular/kontrol/sorgular.ts';
export * from './sorgular/takim/sorgular.ts';
export {
  FASON_DONUSU_ONEKI, FASON_GKK_ACIKLAMASI, type FasonGkkAnahtari, fasonGkkAnahtarlari, fasonGkkAdimKararlari, fasonGkkKararlari, type FasonDonusBagi, birimFasonDonusBaglari,
  fasonNcrEki, fasonRedDonen, fasonNcrSerbesti, karantinadakiFasonDonusleri, partilerinFasonDonusleri,
} from './sorgular/fason-gkk/sorgular.ts';
export {
  type UretimEtiketiAnahtari, type UretimEtiketiHam, type AcikEtiketPayi, type UretimEtiketiYeni, uretimEtiketiSatiriniKilitle, uretimEtiketiKaynaktan, etiketUretimEtiketleri,
  uretimEtiketleriBul, sonUretimEtiketi, satirinAcikEtiketPaylari, lotsuzSatirinAcikEtiketleri, konumunAcikEtiketPaylari, konumEmirUretimEtiketleri, type KonumEmirEtiketi, uretimEtiketiYaz, uretimEtiketiTeslimeBagla, teslimEtiketBaglari,
} from './sorgular/uretim-etiketi/sorgular.ts';
export {
  type AcilisSayimiHam, type AcilisKapsamTuru, acilisDepoKilidi, depodakiAcikSayimlar, kumeyleKesisenSayimlar, rafinKonumlari, acilisRafi, haritaGozKonumlari, konumluHaritaGozleri, bolumDepolari, haritaRafAcikSayimlari,
  acilisKapsamiYaz, acilisKapsamindaMi, type AcilisGoruntuDisiHam, acilisGoruntuDisi, type AcilisYeriHam, acilisYerAra, acilisKonumAra, acilisSayimiBul, acilisSayimlari, acilisSayimiAc, acilisGoruntusuAl, acilisGoruntuSayisi,
  acilisBelgesiBagla, acilisBelgesiMi, acikAcilisDepolari, belgeninSonrakiSirasi, type AcilisSatiriHam, acilisSatiriKaynaktan, acilisSatiriBul,
  type AcilisSatirSuzgeci, acilisSatirlari, type AcilisSayilariHam, acilisSayilari, acilisEtiketliSatirIdleri, sonrakiPaletNo, type AcilisSatiriYeni, acilisSatiriYaz, acilisSatiriIptal,
  acilisKartKilidi, kartinBekleyenOturumlari, kartinBekleyenAcilisSatirlari, acilisSatirlariIdlerle, acilisSatiriYazildi, acilisSatiriNedeni, acilisSayilanToplamlari,
  type AcilisBitirAnahtariHam, acilisBitirAnahtarlari, acilisSayimiBitir, acilisAyrilmisKartlar, acilisBekleyenKartlari, kartinYazilmisAcilisSatiri,
  acilisSatirlariniTasi, acilisSatirDurumlari, type AcilisTekrarHam, acilisTekrarlari, acilisTekrarBul, acilisTekrarAc, acilisTekrarSayildi,
  acilisTekrarSecildi, acilisTekrarIptal, acilisSatirMiktari, acilisOturumKartlari, acilisOturumSatirlariKilitle, type AcilisIptalEngeliHam,
  acilisIptalEngelleri, type AcilisIptalSayilariHam, acilisIptalSayilari, acilisFarkHareketleri, acilisSayimiIptalEt, acilisYazilmisPaletleri,
} from './sorgular/acilis/sorgular.ts';
export { type UretimLotuHam, uretimLotlariListe, emirLotAkisinda, emirAkisiYaz, emrinEskiKartiVar, uretimLotuNoVarMi, adimdanDoganLot, uretimLotuAc, lotPartisiAc, uretimLotuPartileri, hammaddeLotEmirleri, emirLotKilidi, uretimLotuKunyesi, uretimLotuHmPartisi, uretimLotuNoyla, uretimLotuYoldakiTeslimi, partininUretimLotu, hazirliktaLotKaldiMi,
  lotunKoku, type KokSayacHam, kokSayaclariKilitle, kokSayaclariYaz, cocukLotAc, soyYaz, lotunStokluPartileri, konumdakiEmirLotlari,
  type KaliteKarariLotu, karantinaBagla, karantinaBaginiCoz, bolunenLotuYaz, karantinaLotuBul, bagsizKarantinaLotlari, kaliteKarariYaz, karantinaIzVar,
  type BirlesmeLotuHam, birlesmeLotlari, lotPartileri, lotSoyu, type LotSoyuHam } from './sorgular/uretim-lotu/sorgular.ts';
export { type UretimLotuStokHam, emirlerinAcikLotlari, uretimLotlariStogu, uretimLotlariYoldaki } from './sorgular/uretim-lotu/sorgular.ts';
// 4620 D7a
export { emirPartiLotlari, emrinLotAdedi, lotKalanAdetleri, numaraDevirAdedi, partininUretimLotNo, sahipsizAdayLotlar, stokluKapananLotlar } from './sorgular/uretim-lotu/sorgular.ts';
export { lotEmirleri, lotUstleri, type SayimLotuBagiHam, sayimLotuSoyu, partiLotlari, tuketimSoyuGeriAl, tuketimSoyuYaz } from './sorgular/uretim-lotu/sorgular.ts';
export { sepetLotuTasi } from './sorgular/toplama/sorgular.ts';
export { kartlaGidenler, lotunGelisi, lotunSonSarfi, tuketenLot } from './sorgular/uretim-lotu/sorgular.ts';
export { hataliKayitLotlari, hataliSaglamLotu, istasyonLotKartlari, type IstasyonLotKarti } from './sorgular/uretim-lotu/sorgular.ts';
export { SMARTES_DEVRI, elleStatuNeti, fasonOnuGirisiVarMi, gidislerinTasidigi } from './sorgular/smartes-devri/sorgular.ts';
export {
  devreyeDuzeltmesiYaz, type DuzeltilecekHareket, duzeltilecekHareket, type DevreyeHareketi, devreyeHareketleri, devreyeRezerveDususuYaz, emirlerinUrunGirisi, emrinStatuNeti, konumPartiEtiketleri, malzemeSayimTarihleri, sayimDisiUrunGirisi, type SonCikis, yazilmisDevir, yerdekiMiktar, yerdenSonCikis,
} from './sorgular/devreye-alma/sorgular.ts';
export { type EllePayiHam, ellePaylari, ellePayiYaz, elleMalzemeleri, emirlerinEllePayi, elleCikislari, nedenliEllePayi, nedenliAyrilan, gidisEksisiVarMi, lotlarinGecen } from './sorgular/elle-payi/sorgular.ts';
export { emirlerinNetHareketi, geceGunu, sonradanSayilanHaller, type NetHareketHam } from './sorgular/gece-karsilastirma/sorgular.ts';
