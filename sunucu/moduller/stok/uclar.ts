import { ikiliCevap, uc } from '#cekirdek/uc.ts';
import { yetkiYok } from '#cekirdek/hata.ts';
import { islemVarMi } from '#cekirdek/yetki.ts';
import { FASON_DONUS_YETKI_DISI, yalnizFasonDonusuMu } from './kurallar.ts';
import { islerCevabi, emirDetayiCevabi, uretimEmriIsleriCevabi, rafKodGecisiListesiCevabi, rafKodlamaDurumuCevabi, uretimEtiketiCevabi, uretimEtiketiGovdesi } from '#paylasilan/sozlesme/stok.ts';
import { acilisAcGovdesi, acilisKonumSorgusu, acilisYerSorgusu, acilisYerleriCevabi, acilisTekrarCevabi, acilisTekrarKararGovdesi, acilisTekrarSayGovdesi, acilisTekrarlariCevabi, acilisBirlestirCevabi, acilisBirlestirGovdesi, acilisTaslakKartlariCevabi, acilisBitirCevabi, acilisBitirOzetiCevabi, acilisIptalCevabi, acilisIptalOzetiCevabi, acilisKartlariCevabi, acilisLogoFarkiCevabi, acilisKartSorgusu, acilisSatirCevabi, acilisSatirGovdesi, acilisSatirSorgusu, acilisSayimiCevabi, acilisSayimlariCevabi } from '#paylasilan/sozlesme/stok.ts';
import { baslangicDenetleCevabi, baslangicDenetleGovdesi, baslangicGeriAlmaDurumu, baslangicYukleCevabi, baslangicYukleGovdesi } from '#paylasilan/sozlesme/stok.ts';
import {
  acikSiparisSatirlariCevabi, siparisBagiBekleyenlerCevabi, siparisBagiGovdesi, siparisBagiCevabi, fasonAktarimCevabi, fasonAktarimGovdesi, fasonIsleriCevabi, fasonIsleriSorgusu, fasonMalzemesiDuzeltGovdesi, cikisGovdesi, cikisOnerisiCevabi, emirTamamlaGovdesi, emirTamamlamaCevabi, cikisOnerisiSorgusu, depolarCevabi, geriAlGovdesi, akisBaskaYereGovdesi, topluGeriAlGovdesi, hareketCevabi, hareketlerCevabi, hareketlerSorgusu, isKutusuCevabi,
  depoRaflariGovdesi, gozOnerisiCevabi, rafaYerlestirCevabi, parcaHazirlaCevabi, parcaHazirlaGovdesi, parcaHazirlaSorgusu, rafaYerlestirGovdesi, uretimeVerCevabi, kiminMalzemesiCevabi, kiminMalzemesiSorgusu, haritaEslemeCevabi, haritaOzetiCevabi, logoAmbarCevabi, logoAmbarGovdesi, kareKonumuGovdesi, zeminCevabi, gozStoklariSorgusu, gozStoklariCevabi, gozOzetleriCevabi, kimlikParametresi, konumAcGovdesi, panelCevabi, aylikStokDegeriCevabi, aylikStokDegeriSorgusu, stokDegeriCevabi, musteriMallariCevabi, stokDegeriSorgusu, konumAyrintiCevabi, konumCevabi, konumDuzenleCevabi, konumDuzenleGovdesi, konumlarCevabi, konumlarSorgusu, konumMalzemeleriCevabi, konumMalzemeleriSorgusu, malzemeMiktarlariCevabi, malzemeMiktarlariSorgusu, malKabulAyrintiCevabi,
  iadeSevkleriCevabi, iadeSevkleriSorgusu, iadeSikayetleriCevabi, iadeSikayetleriSorgusu, malKabulCevabi, malKabulDuzeltGovdesi, malKabulGovdesi, malKabullerCevabi, malKabullerSorgusu, malzemeAyarGovdesi, malzemeAyrintiCevabi, malzemeKartBilgileriCevabi, partiBelgeParametresi, siparisIrsaliyeleriCevabi, siparisIrsaliyeleriSorgusu, sonPartilerCevabi, sonPartilerSorgusu,
  malzemelerCevabi, malzemelerSorgusu, malzemeOzetiCevabi, malzemeOzetiSorgusu, sayfaSorgusu, partiIziCevabi, partilerCevabi, partilerSorgusu, rafAcGovdesi,
  rafCevabi, rafDuzenleCevabi, rafDuzenleGovdesi, raflarCevabi, raflarSorgusu, rafMatrisiCevabi, sayimCevabi, sayimEsigiGovdesi, sayimFarkiOnayGovdesi, sayimFarkiRedGovdesi, sayimFarklariCevabi, sayimGovdesi, sayimListesiCevabi, surumGovdesi, konumPasifGovdesi, statuDegistirGovdesi, tasimaGovdesi, uretimGirisiGovdesi,
  artanHedefleriCevabi, artanHedefleriSorgusu, artanOnayiIsteGovdesi, artanParcalarCevabi, artanVerCevabi, artanVerGovdesi, emirFisleriCevabi, emirMalzemeHazirlaCevabi, emirMalzemeHazirlaGovdesi, rezerveEtGovdesi, rezerveKaldirGovdesi, rezervelerCevabi, sahipsizStatuluCevabi, statuluKarsilastirmaCevabi, sktDuzeltCevabi, sktDuzeltGovdesi, turListesiCevabi, turListesiParametresi,
  sifirlamaAdaylariCevabi, sifirlamaCevabi, sifirlamaGovdesi, sonDuzeltmelerCevabi, sonDuzeltmelerSorgusu, topluSayimOnayCevabi, topluSayimOnayGovdesi,
} from '#paylasilan/sozlesme/stok.ts';
import { gozKalemiGovdesi, gozKalemiSemasi, gozKalemiSilGovdesi, kayitCevabi, rafKodlamaGovdesi, rafKodlamaOnizlemeCevabi, rafKodlamaOnizlemeSorgusu } from '#paylasilan/sozlesme/atolye.ts';
import { ikinciMenuSayacSemasi } from '#paylasilan/ikinci-menu.ts';
import { z } from 'zod';
import {
  araCevabi, araSorgusu, sayimBekleyenlerCevabi, yerlesimCevabi, yerlesimKaydetGovdesi, adimToplaGovdesi, toplamaAcGovdesi, toplamaAdimParametresi, toplamaAyrintiCevabi, toplamaKapatGovdesi, toplamalarCevabi, toplamalarSorgusu,
  fisAyrintiCevabi, fisCevabi, fislerCevabi, fislerSorgusu, kodCozCevabi, kodCozSorgusu, okutCozCevabi, kisiKoduCevabi, sepetCevabi, sepetDegistirGovdesi, sepetDevralGovdesi, goturulecekCevabi, sepetEkleGovdesi, sepetTeslimCevabi, stoktanDusGovdesi, teslimGovdesi,
  istekTeslimGovdesi, stokOzetiCevabi, malzemeIstegiCevabi, malzemeIstekleriCevabi, malzemeIstekleriSorgusu,
  fasonBirakGovdesi, fasonGeriCekCevabi, fasonGeriCekGovdesi, fasonTasiCevabi, fasonTasiGovdesi, fasonTasimaCevabi, fasonTeslimAlGovdesi, istasyonSepetiCevabi, istasyonSepetiSorgusu, istasyonSepetleriCevabi, istasyonEtiketleriCevabi, istasyonSepetleriSorgusu, gelecekSepetCevabi, isMalzemeleriCevabi, isMalzemesiIsteGovdesi, sepettenCekGovdesi, uretimHazirligiCevabi, uretimHazirligiGovdesi, istekAcGovdesi, istekMalzemeleriCevabi, istekMalzemeSorgusu, teslimAlGovdesi, teslimCevabi, teslimGonderGovdesi, teslimKutusuCevabi, teslimReddetGovdesi, yerdekiStokCevabi, yerdekiStokSorgusu,
  istekKabulGovdesi, istekReddetGovdesi, malzemeYerleriSorgusu, malzemeYerleriCevabi, okutarakAlSorgusu, okutarakAlCevabi, okutarakAlGovdesi, itirazGovdesi,
} from '#paylasilan/sozlesme/stok.ts';
import { depoCikisCevabi, emirsizFasonCevabi, emirsizFasonGovdesi, emirsizFasonSecenekleriCevabi, emirsizFasonSecenekleriSorgusu, fasonHurdaCevabi, fasonHurdaGovdesi, depoCikisGovdesi, araclaGonderimCevabi, araclaGonderimGovdesi, depoGonderimBilgisi, depoGonderimGovdesi, depoGonderimSorgusu, depoSevkCevabi, sonIslemlerimCevabi } from '#paylasilan/sozlesme/stok.ts';
import { hataliGonderCevabi, hataliTeslimCevabi, hataliTeslimGovdesi, hataliTeslimParametresi, karantinaAlanlariCevabi, teslimBekleyenHatalilarCevabi, teslimBekleyenHatalilarSorgusu } from '#paylasilan/sozlesme/stok.ts';
import { baslatmaKartiCevabi, baslatmaKartiSorgusu, istegeLotlarlaGonderGovdesi, teslimLotlariCevabi, teslimLotlariSorgusu } from '#paylasilan/sozlesme/stok.ts';
import { seriAdetGovdesi, seriEkleGovdesi, seriIslendiGovdesi, seriListeCevabi, seriListelerCevabi, seriListeParametresi, seriSatirParametresi } from '#paylasilan/sozlesme/stok.ts';
import { lotBekleyenKartlarCevabi, refakatIziCevabi, teslimZinciriCevabi, refakatKartlariCevabi, refakatKartlariSorgusu, refakatKolAcGovdesi, refakatLotaBaglaCevabi, refakatLotaBaglaGovdesi, refakatPartileriCevabi, refakatPartisiAcGovdesi, refakatPartisiCevabi, refakatPartisiKartiCevabi, refakatKartSatirlariCevabi, kartlaAlGovdesi, sepetTeslimEtGovdesi, sepetTeslimEtCevabi } from '#paylasilan/sozlesme/stok.ts';
import { malzemeTakibiCevabi } from '#paylasilan/sozlesme/stok-malzeme-takibi.ts';
import { statulerCevabi } from '#paylasilan/sozlesme/recete-rota.ts';
import { akisDuzeltGovdesi, akisDuzeltYerleriCevabi, akisDuzeltYerleriSorgusu } from '#paylasilan/sozlesme/stok-akis-duzelt.ts';
import { eskiKayitDuzeltCevabi, eskiKayitDuzeltGovdesi, eskiKayitlarCevabi } from '#paylasilan/sozlesme/stok-eski-kayit.ts';
import { STOK_ESLEME_ISLEMLERI } from '#paylasilan/islemler.ts';
import { STOK_ISLEMLERI } from '#paylasilan/islemler/stok.ts';
import { devreyeDuzeltCevabi, devreyeDuzeltGovdesi, devreyeFisi, devreyeHareketiCevabi, devreyeHareketiSorgusu } from '#paylasilan/sozlesme/stok.ts';
import { bakilacakIslerCevabi, defterDenetimiCevabi, defterFarklariCevabi, malzemeFisiAyrintiCevabi, malzemeFisiGonderGovdesi, malzemeFisiOzeti, malzemeFisleriCevabi, malzemeFisleriSorgusu } from '#paylasilan/sozlesme/stok.ts';
import { fazlaAyrintisiCevabi, fazlaDogruGovdesi, fazlaSorgusu } from '#paylasilan/sozlesme/fazla.ts';
import { malKabulSatirlariCevabi, malKabulSatirlariSorgusu } from '#paylasilan/sozlesme/stok-mal-kabul-satirlari.ts';
import { irsaliyeBelgeleriCevabi, irsaliyeBelgeParametresi, irsaliyeEkleGovdesi, irsaliyeParametresi } from '#paylasilan/sozlesme/stok-irsaliye.ts';
import { malKabulTaslagiCevabi, malKabulTaslagiKaydetCevabi, malKabulTaslagiKaydetGovdesi, malKabulTaslagiSilGovdesi } from '#paylasilan/sozlesme/stok-mal-kabul-taslagi.ts';
import {
  artikParcaCevabi, artikParcaGovdesi, artikParcaKapatGovdesi, artikParcaParametresi, artikParcalarCevabi, artikParcalarSorgusu, ayirmaCevabi, ayirmaIlerletGovdesi,
  ayirmaIptalGovdesi, ayirmaIstekleriCevabi, ayirmaIstekleriSorgusu, ayirmaParametresi, ihtiyaclarCevabi, olcuAramaCevabi, olcuAramaSorgusu, stoktanKarsilaGovdesi,
} from '#paylasilan/sozlesme/stok-kontrol.ts';
import {
  isinLotlariCevabi, lotAyirCevabi, uretimLotlariCevabi, uretimLotuBirlesmeCevabi, uretimLotuBirlesmeSorgusu, uretimLotuBirlestirCevabi, uretimLotuBirlestirGovdesi, uretimLotuEmreBaglaCevabi, uretimLotuEmreBaglaGovdesi, sahipsizUretimLotlariCevabi, sahipsizUretimLotlariSorgusu, uretimLotuBolCevabi, uretimLotuBolGovdesi, uretimLotuYenidenBasGovdesi,
  uretimLotuBolmeCevabi, uretimLotuSoyuCevabi,
} from '#paylasilan/sozlesme/stok.ts';
import { uretimGirisiCevabi, uretimGirisiKaydetCevabi, uretimGirisiKaydetGovdesi, uretimGirisiKayitlariCevabi, uretimGirisiKayitParametresi, uretimGirisiKontrolCevabi, uretimGirisiKontrolGovdesi, uretimGirisiSorgusu } from '#paylasilan/sozlesme/uretim-girisi.ts';
import { ADIMLI_OKUMA_ISLEMLERI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { disFirmalarCevabi } from '#paylasilan/sozlesme/stok-dis-firmalar.ts';
import { statuluKarsilastirma } from './statulu-karsilastirma.ts';
import { bakilacakIsler } from './bakilacak-isler.ts';
import * as s from './servis.ts';
import * as mf from './malzeme-fisi.ts';
import { emrinFisleri } from './emir-fisleri.ts';
import { devreyeFisiGonder, devreyeFisindenVazgec } from './devreye-fisi.ts';
import { emirMalzemesiHazirla } from './servis/emir-isleri.ts';
import { parcaHazirla, parcaHazirlaBilgisi } from './servis/parca-hazirla.ts';
import { sayimListesi } from './servis/sayim-listesi.ts';
import { uretimeVerBilgisi } from './servis/uretime-ver.ts';

// ST5 a: stoğu stok sayfası ya da bir stok işlemi olan okur (ADR 0007). Menü sayacı kabuğundur, oturumla açık kalır.
// Yazma komutları POST'tur ve kendi işlemini ister; yinelenince iki kez yazacak olanlar tekrar korumalıdır (ağ hatasından
// sonraki yeniden gönderim ikinci mal kabul ya da hareket açmaz). Sürümlü, tekil ya da bir kez yapılan komut bayrak almaz.
const OKUMA = { biri: ['sayfa.stok', ...STOK_ISLEMLERI] } as const;
// Satın alma Malzemeler'de hammadde sertifikasını, siparişte irsaliyesini gösterir; cevap fiyat taşımaz.
const SON_PARTI_OKUMA = { biri: ['sayfa.stok', ...STOK_ISLEMLERI, 'satin-alma.oku', 'satin-alma.yaz'] } as const;
// Sayfayı açabilen rol sayfanın okuduğu veriyi de görür (kart #746, karar 3 a): Rota'nın Stok bölümü kart listesini ve son
// hareketleri, Planlama'nın malzeme planı ve terminleri açık sipariş satırlarını okur. Yalnız okuma; cevaplar fiyat taşımaz.
const ROTA_STOK_OKUMA = { biri: [...OKUMA.biri, 'sayfa.rota'] } as const;
// Haritadan eşleme raf, konum ya da depo haritası yazımının ardından koşar (3165 a): üçünden biri yeter.
const ESLEME = { biri: STOK_ESLEME_ISLEMLERI } as const;
// 3398 (surum 4 a): Stok kontrol sayfası satın alma ve planlamanın ortak sayfasıdır; ölçüyle arama ve artık listesi stok okumasına ek
// olarak satın almacıya ve planlayıcıya açıktır. Artığı depo keserken kaydeder (stok.cikis; VARSAYIM, yeni işlem yok).
const KONTROL_OKUMA = { biri: [...OKUMA.biri, 'satin-alma.yaz', 'plan.yaz'] } as const;
const ACIK_SIPARIS_OKUMA = { biri: ['stok.giris', 'plan.planlama-oku'] } as const;
// 4770: Üretim girişi, Üretim akışının ikinci görünümüdür; akışı okuyan okur (stok okuması gerekmez, cevap stok miktarı taşımaz).
const URETIM_GIRISI_OKUMA = { biri: ADIMLI_OKUMA_ISLEMLERI } as const;
const FAZLA_OKUMA = { biri: [...ACIK_SIPARIS_OKUMA.biri, 'stok.geri-al', 'satin-alma.oku', 'satin-alma.yaz', 'satin-alma.onayla'] } as const;
const AKIS_OKUMA = { biri: [...OKUMA.biri, 'stok.istek'] } as const;
// 4394 yetki kartı a: fason dönüşü Üretim akışından da yazılır; dar yetki yalnız fason işine bağlı dönüş satırını yazar (yalnizFasonDonusuMu).
// Açık sipariş satırlarını bu roller (planlama, üretim müdürü) plan okumasıyla zaten okur.
const FASON_DONUS_YAZMA = { biri: ['stok.giris', 'stok.fason-donus'] } as const;
// Mal kabulü yazan ve düzelten sorar.
const KIMIN_OKUMA = { biri: ['stok.giris', 'stok.fason-donus', 'stok.geri-al'] } as const;
export const uclar = [
  uc({ yontem: 'GET', yol: '/stok/is-kutusu', yetki: OKUMA, cevap: isKutusuCevabi, isle: ({ db, kullanici }) => s.isKutusu(db, kullanici.islemler, kullanici.id) }),
  uc({ yontem: 'GET', yol: '/stok/ozet', yetki: 'oturum', sahiplik: 'yok', cevap: stokOzetiCevabi, isle: ({ db, kullanici }) => s.stokOzeti(db, kullanici.islemler) }),
  uc({ yontem: 'GET', yol: '/stok/menu-sayaclari', yetki: 'oturum', sahiplik: 'yok', cevap: ikinciMenuSayacSemasi, isle: ({ db, kullanici, gunluk }) => s.menuSayaclari(db, kullanici, gunluk) }),
  uc({ yontem: 'GET', yol: '/stok/panel', yetki: OKUMA, cevap: panelCevabi, isle: ({ db, kullanici }) => s.panel(db, kullanici.islemler) }),
  uc({ yontem: 'GET', yol: '/stok/musteri-mallari', yetki: OKUMA, cevap: musteriMallariCevabi, isle: ({ db, kullanici }) => s.musteriMallari(db, kullanici) }),
  uc({ yontem: 'GET', yol: '/stok/kimin-malzemesi', yetki: KIMIN_OKUMA, sorgu: kiminMalzemesiSorgusu, cevap: kiminMalzemesiCevabi, isle: ({ db, kullanici, sorgu }) => s.kiminMalzemesi(db, kullanici, sorgu.malzemeler) }),
  // 1382 d: değer finans rakamıdır (#680); stoğu okuyan uca ulaşır, değeri yalnız finans.oku olan görür.
  uc({ yontem: 'GET', yol: '/stok/deger', yetki: OKUMA, sorgu: stokDegeriSorgusu, cevap: stokDegeriCevabi, isle: ({ db, kullanici, sorgu }) => s.stokDegeriOku(db, kullanici.islemler, sorgu.yontem) }),
  uc({ yontem: 'GET', yol: '/stok/panel/aylik-deger', yetki: OKUMA, sorgu: aylikStokDegeriSorgusu, cevap: aylikStokDegeriCevabi, isle: ({ db, kullanici, sorgu }) => s.aylikStokDegeri(db, kullanici.islemler, sorgu.ay, sorgu.yontem) }),
  // Teslim paneli (stok.istek) parçanın statüsünü adıyla gösterir; statü adı stok miktarı taşımaz (Akış A provası D2).
  uc({ yontem: 'GET', yol: '/stok/statuler', yetki: { biri: [...OKUMA.biri, 'stok.istek'] }, cevap: statulerCevabi, isle: ({ db }) => s.statuler(db) }),
  uc({ yontem: 'GET', yol: '/stok/depolar', yetki: OKUMA, cevap: depolarCevabi, isle: ({ db }) => s.depoListesi(db) }),
  uc({ yontem: 'POST', tekrarKorumali: true, yol: '/stok/depolar/:id/logo-ambar', yetki: 'stok.harita-yaz', parametre: kimlikParametresi, govde: logoAmbarGovdesi, cevap: logoAmbarCevabi,
    isle: ({ db, parametre, govde, denetimEki }) => s.depoAmbariDegistir(db, parametre.id, govde.ambarNo, denetimEki) }),

  // 4470: depo işleri tablosu; stok okuma kümesi. Satırlar kaynak başına kendi okuma yetkisiyle süzülür (D2).
  uc({ yontem: 'GET', yol: '/stok/isler', yetki: OKUMA, cevap: islerCevabi, isle: ({ db, kullanici, gunluk }) => s.isler(db, kullanici, s.IS_OKUYUCULARI, gunluk) }),
  // 4655: Üretim emri işleri (açık emirler, adımları, malzeme, konum, sevk). Eylemleri Depo işleriyle aynı uçlardır.
  uc({ yontem: 'GET', yol: '/stok/uretim-emri-isleri', yetki: OKUMA, cevap: uretimEmriIsleriCevabi, isle: ({ db, kullanici, gunluk }) => s.uretimEmriIsleri(db, kullanici, gunluk) }),
  // 4770: emirlerin operasyon sayıları ve eksik ya da çelişkili olanlar; kayitlar bir operasyonun toplamını oluşturan satırlardır.
  uc({ yontem: 'GET', yol: '/stok/uretim-girisi-tablosu', yetki: URETIM_GIRISI_OKUMA, sorgu: uretimGirisiSorgusu, cevap: uretimGirisiCevabi, isle: ({ db, sorgu }) => s.uretimGirisiTablosu(db, sorgu) }),
  uc({ yontem: 'GET', yol: '/stok/uretim-girisi-tablosu/:isEmriId/kayitlar', yetki: URETIM_GIRISI_OKUMA, parametre: uretimGirisiKayitParametresi, cevap: uretimGirisiKayitlariCevabi, isle: ({ db, parametre }) => s.uretimGirisiKayitlari(db, parametre.isEmriId) }),
  // D2: doğru toplamı yazma. Terminal sayımını azaltma ve bitmiş operasyonu açma ayrıca kendi yetkisini ister (servis denetler). Kontrol yazıp geri alır.
  uc({ yontem: 'POST', yol: '/stok/uretim-girisi-tablosu/kontrol', yetki: 'uretim-emirleri.uretim-ekle', tekrarKorumali: true, kilitlenmedeYinele: true, govde: uretimGirisiKontrolGovdesi, cevap: uretimGirisiKontrolCevabi, isle: ({ db, kullanici, govde }) => s.uretimGirisiniKontrolEt(db, kullanici, govde) }),
  uc({ yontem: 'POST', yol: '/stok/uretim-girisi-tablosu/kaydet', yetki: 'uretim-emirleri.uretim-ekle', tekrarKorumali: true, kilitlenmedeYinele: true, govde: uretimGirisiKaydetGovdesi, cevap: uretimGirisiKaydetCevabi, isle: ({ db, kullanici, govde, denetimEki }) => s.uretimGirisiniKaydet(db, kullanici, govde, denetimEki) }),
  // 4746: açılan satırın ayrıntısı (adım adım yapılacak işler, malzemenin yeri, siparişler).
  uc({ yontem: 'GET', yol: '/stok/uretim-emri-isleri/:id', yetki: OKUMA, parametre: kimlikParametresi, cevap: emirDetayiCevabi, isle: ({ db, kullanici, parametre, gunluk }) => s.emirDetayi(db, kullanici, parametre.id, gunluk) }),
  // 4707: Türkiye haritasında dışarıda işi olan firmalar; koordinat ve termin kendi okuma yetkisiyle dolar.
  uc({ yontem: 'GET', yol: '/stok/dis-firmalar', yetki: OKUMA, cevap: disFirmalarCevabi, isle: ({ db, kullanici }) => s.disFirmalar(db, kullanici) }),
  uc({ yontem: 'GET', yol: '/stok/konumlar', yetki: OKUMA, sorgu: konumlarSorgusu, cevap: konumlarCevabi, isle: ({ db, sorgu }) => s.konumListesi(db, sorgu) }),
  // 3582: alternatif kartların stok miktarı; yeni işlem yok, stok okuma kümesi.
  uc({ yontem: 'GET', yol: '/stok/malzeme-miktarlari', yetki: OKUMA, sorgu: malzemeMiktarlariSorgusu, cevap: malzemeMiktarlariCevabi, isle: ({ db, sorgu }) => s.malzemeMiktarlari(db, sorgu.idler) }),
  uc({ yontem: 'GET', yol: '/stok/konum-malzemeleri', yetki: OKUMA, sorgu: konumMalzemeleriSorgusu, cevap: konumMalzemeleriCevabi, isle: ({ db, sorgu }) => s.konumMalzemeleri(db, sorgu) }),
  uc({ yontem: 'GET', yol: '/stok/konumlar/:id', yetki: OKUMA, parametre: kimlikParametresi, cevap: konumAyrintiCevabi, isle: ({ db, parametre }) => s.konumAyrintisi(db, parametre.id) }),
  // 4604 D3: kare konumu konum açma değildir (kod ve yer kareden gelir); depoda stok koyan, sayan ya da konum tanımlayan açar.
  uc({ yontem: 'POST', tekrarKorumali: true, yol: '/stok/zemin-kareleri/konum', yetki: { biri: ['stok.konum-yaz', 'stok.giris', 'stok.transfer', 'stok.sayim'] }, govde: kareKonumuGovdesi, cevap: konumCevabi,
    isle: ({ db, govde }) => s.kareKonumuAc(db, govde) }),
  uc({ yontem: 'POST', yol: '/stok/konumlar', yetki: 'stok.konum-yaz', govde: konumAcGovdesi, cevap: konumCevabi, isle: ({ db, govde }) => s.konumAc(db, govde) }),
  uc({ yontem: 'GET', yol: '/stok/goz-stoklari', yetki: OKUMA, sorgu: gozStoklariSorgusu, cevap: gozStoklariCevabi, isle: ({ db, sorgu }) => s.gozStoklari(db, sorgu.gozIdler) }),
  uc({ yontem: 'GET', yol: '/stok/goz-ozetleri', yetki: OKUMA, sorgu: gozStoklariSorgusu, cevap: gozOzetleriCevabi, isle: ({ db, sorgu }) => s.gozOzetleri(db, sorgu.gozIdler) }),
  uc({ yontem: 'GET', yol: '/stok/harita-ozeti', yetki: OKUMA, cevap: haritaOzetiCevabi, isle: ({ db }) => s.haritaOzeti(db) }),
  uc({ yontem: 'GET', yol: '/stok/zemin', yetki: OKUMA, cevap: zeminCevabi, isle: ({ db }) => s.zeminIzgarasi(db) }),
  // Stok Merkezi > Depo: stok deposu bölümünün rafı ve göz kalemi (DEP-61, kart #1304). Kayıt Fabrika Haritası'nındır.
  uc({ yontem: 'POST', yol: '/stok/depo-bolumleri/:id/raflari-kaydet', yetki: 'stok.raf-yaz', parametre: kimlikParametresi, govde: depoRaflariGovdesi, cevap: kayitCevabi, isle: ({ db, kullanici, parametre, govde }) => s.depoRaflariKaydet(db, parametre.id, govde, kullanici.id) }),
  uc({ yontem: 'POST', yol: '/stok/depo-goz-kalemleri/yaz', yetki: 'stok.harita-yaz', govde: gozKalemiGovdesi, cevap: gozKalemiSemasi, isle: ({ db, kullanici, govde }) => s.depoGozKalemiYaz(db, govde, kullanici.id) }),
  uc({ yontem: 'POST', yol: '/stok/depo-goz-kalemleri/sil', yetki: 'stok.harita-yaz', govde: gozKalemiSilGovdesi, cevap: z.undefined(), isle: async ({ db, govde }) => { await s.depoGozKalemiSil(db, govde.id); return undefined; } }),
  // 3168, 3171 a: raf kodlaması Stok > Ayarlar'dan; değişim ve yeniden numaralama konum kodlarıyla aynı kayıtta (yetki stok.raf-yaz, R6).
  uc({ yontem: 'GET', yol: '/stok/raf-kodlama', yetki: OKUMA, cevap: rafKodlamaDurumuCevabi, isle: ({ db }) => s.rafKodlamaOku(db) }),
  uc({ yontem: 'GET', yol: '/stok/raf-kodlama/gecis', yetki: OKUMA, cevap: rafKodGecisiListesiCevabi, isle: ({ db }) => s.rafKodGecisiListesi(db) }),
  uc({ yontem: 'POST', tekrarKorumali: true, yol: '/stok/raf-kodlama/gecis/basildi', yetki: 'stok.raf-yaz', cevap: rafKodlamaDurumuCevabi, isle: ({ db, kullanici }) => s.rafKodGecisiBasildi(db, kullanici.id) }),
  uc({ yontem: 'GET', yol: '/stok/raf-kodlama/onizleme', yetki: 'stok.raf-yaz', sorgu: rafKodlamaOnizlemeSorgusu, cevap: rafKodlamaOnizlemeCevabi, isle: ({ db, sorgu }) => s.rafKodlamaOnizleme(db, sorgu.kodlama) }),
  uc({ yontem: 'POST', tekrarKorumali: true, yol: '/stok/raf-kodlama/degistir', yetki: 'stok.raf-yaz', govde: rafKodlamaGovdesi, cevap: haritaEslemeCevabi, isle: ({ db, kullanici, govde, denetimEki }) => s.rafKodlamaDegistir(db, govde, kullanici.id, denetimEki) }),
  uc({ yontem: 'POST', tekrarKorumali: true, yol: '/stok/harita-raflari/:id/yeniden-numarala', yetki: 'stok.raf-yaz', parametre: kimlikParametresi, cevap: haritaEslemeCevabi, isle: ({ db, parametre, denetimEki }) => s.rafYenidenNumarala(db, parametre.id, denetimEki) }),
  uc({ yontem: 'POST', yol: '/stok/konumlar/haritadan-esle', yetki: ESLEME, cevap: haritaEslemeCevabi, isle: ({ db }) => s.haritadanEsle(db) }),
  uc({ yontem: 'POST', yol: '/stok/konumlar/:id/duzenle', yetki: 'stok.konum-yaz', parametre: kimlikParametresi, govde: konumDuzenleGovdesi, cevap: konumDuzenleCevabi, isle: ({ db, parametre, govde }) => s.konumDuzenle(db, parametre.id, govde) }),
  uc({ yontem: 'POST', yol: '/stok/konumlar/:id/pasif-yap', yetki: 'stok.konum-yaz', parametre: kimlikParametresi, govde: konumPasifGovdesi, cevap: konumCevabi, isle: ({ db, parametre, govde, denetimEki }) => s.konumPasif(db, parametre.id, govde, denetimEki) }),

  uc({ yontem: 'GET', yol: '/stok/raflar', yetki: OKUMA, sorgu: raflarSorgusu, cevap: raflarCevabi, isle: ({ db, sorgu }) => s.rafListesi(db, sorgu) }),
  uc({ yontem: 'GET', yol: '/stok/raflar/:id', yetki: OKUMA, parametre: kimlikParametresi, cevap: rafMatrisiCevabi, isle: ({ db, parametre }) => s.rafMatrisi(db, parametre.id) }),
  uc({ yontem: 'POST', yol: '/stok/raflar', yetki: 'stok.raf-yaz', govde: rafAcGovdesi, cevap: rafCevabi, isle: ({ db, govde }) => s.rafAc(db, govde) }),
  uc({ yontem: 'POST', yol: '/stok/raflar/:id/duzenle', yetki: 'stok.raf-yaz', parametre: kimlikParametresi, govde: rafDuzenleGovdesi, cevap: rafDuzenleCevabi, isle: ({ db, parametre, govde }) => s.rafDuzenle(db, parametre.id, govde) }),
  uc({ yontem: 'POST', yol: '/stok/raflar/:id/pasif-yap', yetki: 'stok.raf-yaz', parametre: kimlikParametresi, govde: surumGovdesi, cevap: rafCevabi, isle: ({ db, parametre, govde }) => s.rafPasif(db, parametre.id, govde.surum) }),

  uc({ yontem: 'GET', yol: '/stok/malzemeler', yetki: ROTA_STOK_OKUMA, sorgu: malzemelerSorgusu, cevap: malzemelerCevabi, isle: ({ db, sorgu }) => s.malzemeListesi(db, sorgu) }),
  uc({ yontem: 'GET', yol: '/stok/malzemeler/:id', yetki: OKUMA, parametre: kimlikParametresi, cevap: malzemeAyrintiCevabi, isle: ({ db, parametre }) => s.malzemeAyrintisi(db, parametre.id) }),
  uc({ yontem: 'GET', yol: '/stok/malzemeler/:id/ozet', yetki: OKUMA, parametre: kimlikParametresi, sorgu: malzemeOzetiSorgusu, cevap: malzemeOzetiCevabi, isle: ({ db, parametre, sorgu }) => s.siparisIcinMalzemeOzeti(db, parametre.id, sorgu.siparisBirimi) }),
  uc({ yontem: 'GET', yol: '/stok/malzemeler/:id/cikis-onerisi', yetki: OKUMA, parametre: kimlikParametresi, sorgu: cikisOnerisiSorgusu, cevap: cikisOnerisiCevabi, isle: ({ db, parametre, sorgu }) => s.cikisOnerisiOku(db, parametre.id, sorgu.miktar) }),
  uc({ yontem: 'GET', yol: '/stok/malzemeler/:id/son-partiler', yetki: SON_PARTI_OKUMA, parametre: kimlikParametresi, sorgu: sonPartilerSorgusu, cevap: sonPartilerCevabi,
    isle: async ({ db, parametre, sorgu }) => ({ partiler: await (sorgu.uretilen === undefined ? s.sonPartiler : s.sonUretilenPartiler)(db, parametre.id, sorgu.sinir) }) }),
  uc({ yontem: 'GET', yol: '/stok/malzemeler/:id/goz-onerisi', yetki: OKUMA, parametre: kimlikParametresi, cevap: gozOnerisiCevabi, isle: ({ db, parametre }) => s.gozOnerisi(db, parametre.id) }),
  // Malzeme kartı (Malzemeler ve Hizmetler) bu iki değeri gösterir; kartı açabilen herkes görür.
  uc({ yontem: 'GET', yol: '/stok/malzeme-kart-bilgileri', yetki: 'oturum', sahiplik: 'yok', sorgu: sayfaSorgusu, cevap: malzemeKartBilgileriCevabi, isle: ({ db, sorgu }) => s.malzemeKartBilgileri(db, sorgu) }),
  uc({ yontem: 'POST', yol: '/stok/malzemeler/:id/ayar-duzenle', yetki: 'stok.malzeme-ayari', parametre: kimlikParametresi, govde: malzemeAyarGovdesi, cevap: malzemeAyrintiCevabi, isle: ({ db, parametre, govde }) => s.malzemeAyariYaz(db, parametre.id, govde) }),

  uc({ yontem: 'GET', yol: '/stok/partiler', yetki: OKUMA, sorgu: partilerSorgusu, cevap: partilerCevabi, isle: ({ db, sorgu }) => s.partiListesi(db, sorgu) }),
  uc({ yontem: 'GET', yol: '/stok/partiler/:id/belgeler/:belgeId', yetki: OKUMA, parametre: partiBelgeParametresi, cevap: ikiliCevap, isle: ({ db, parametre }) => s.partiBelgeDosyasi(db, parametre.id, parametre.belgeId) }),
  // 2099-6 a: tür listeleri (kimyasal, kesici takım, aparat) Stok Merkezi okumasıyla açılır.
  uc({ yontem: 'GET', yol: '/stok/tur-listeleri/:liste', yetki: OKUMA, parametre: turListesiParametresi, cevap: turListesiCevabi, isle: ({ db, parametre }) => s.turListesi(db, parametre.liste) }),
  // 2099-2 c, 2099-5 a: lotun SKT düzeltmesi yalnız müdürdedir (stok.skt-onayla); eski ve yeni tarih değişiklik defterine düşer.
  uc({ yontem: 'POST', kilitlenmedeYinele: true, tekrarKorumali: true, yol: '/stok/partiler/:id/son-kullanma', yetki: 'stok.skt-onayla', parametre: kimlikParametresi, govde: sktDuzeltGovdesi, cevap: sktDuzeltCevabi, isle: ({ db, kullanici, parametre, govde }) => s.sktDuzelt(db, kullanici.id, parametre.id, govde) }),
  uc({ yontem: 'GET', yol: '/stok/partiler/:id/iz', yetki: OKUMA, parametre: kimlikParametresi, cevap: partiIziCevabi, isle: ({ db, parametre }) => s.partiIzi(db, parametre.id) }),

  uc({ yontem: 'GET', yol: '/stok/fason-isleri', yetki: FASON_DONUS_YAZMA, sorgu: fasonIsleriSorgusu, cevap: fasonIsleriCevabi, isle: ({ db, sorgu }) => s.fasonIsleri(db, sorgu) }),
  // 3708: kaynağında muayene (sonraki adım fason) ve kontrolsüz geçişte fason adımı aktarımla kapanır; yetki fason dönüşünü yazanla aynıdır.
  uc({ yontem: 'POST', kilitlenmedeYinele: true, tekrarKorumali: true, yol: '/stok/fason-aktarimi', yetki: 'stok.giris', govde: fasonAktarimGovdesi, cevap: fasonAktarimCevabi, isle: ({ db, kullanici, govde }) => s.fasonAktar(db, kullanici.id, govde) }),
  // 4560 D3 (tur 2 a): siparişsiz fason dönüşleri; dönüşü yazan (dar yetki dahil) bekleyeni görür, bağı yalnız mal kabul yetkisi kurar.
  uc({ yontem: 'GET', yol: '/stok/fason-siparis-bekleyenler', yetki: FASON_DONUS_YAZMA, cevap: siparisBagiBekleyenlerCevabi, isle: ({ db }) => s.siparisBagiBekleyenleri(db) }),
  uc({ yontem: 'POST', kilitlenmedeYinele: true, tekrarKorumali: true, yol: '/stok/mal-kabul-satirlari/:id/siparis-bagla', yetki: 'stok.giris', parametre: kimlikParametresi, govde: siparisBagiGovdesi, cevap: siparisBagiCevabi,
    isle: ({ db, kullanici, parametre, govde, denetimEki }) => s.siparisBagla(db, kullanici, parametre.id, govde, denetimEki) }),
  // 4892: müşteri iadesinde "Hangi sevkten geldi?" seçimi.
  uc({ yontem: 'GET', yol: '/stok/iade-sevkleri', yetki: 'stok.giris', sorgu: iadeSevkleriSorgusu, cevap: iadeSevkleriCevabi,
    isle: ({ db, sorgu }) => s.iadeSevkleri(db, { malzemeId: Number(sorgu.malzemeId), firmaId: Number(sorgu.firmaId), duzeltilenId: sorgu.duzeltilenId === undefined ? null : Number(sorgu.duzeltilenId) }) }),
  // 4892: parçadan önce açılmış müşteri şikâyeti seçimi; mal kabul yapan görür, kaydın kendisini Kalite Merkezi açar.
  uc({ yontem: 'GET', yol: '/stok/iade-sikayetleri', yetki: 'stok.giris', sorgu: iadeSikayetleriSorgusu, cevap: iadeSikayetleriCevabi,
    isle: ({ db, sorgu }) => s.iadeSikayetleri(db, { malzemeId: Number(sorgu.malzemeId), firmaId: Number(sorgu.firmaId), duzeltilenId: sorgu.duzeltilenId === undefined ? null : Number(sorgu.duzeltilenId) }) }),
  // 4839, 4726: hatası düzelmiş iki işin yanlış kalmış eski kayıtları; yalnız veri temizleme yetkisi görür ve seçerek düzeltir.
  uc({ yontem: 'GET', yol: '/stok/eski-kayitlar', yetki: 'ayarlar.veri-temizle', cevap: eskiKayitlarCevabi, isle: ({ db }) => s.eskiKayitlar(db) }),
  uc({ yontem: 'POST', kilitlenmedeYinele: true, tekrarKorumali: true, yol: '/stok/eski-kayitlar/duzelt', yetki: 'ayarlar.veri-temizle', govde: eskiKayitDuzeltGovdesi, cevap: eskiKayitDuzeltCevabi,
    isle: ({ db, kullanici, govde, denetimEki }) => s.eskiKayitlariDuzelt(db, kullanici, govde, denetimEki) }),
  uc({ yontem: 'GET', yol: '/stok/acik-siparis-satirlari', yetki: ACIK_SIPARIS_OKUMA, cevap: acikSiparisSatirlariCevabi, isle: ({ db }) => s.acikSiparisSatirlari(db) }),
  uc({ yontem: 'POST', kilitlenmedeYinele: true, tekrarKorumali: true, yol: '/stok/mal-kabul', yetki: FASON_DONUS_YAZMA, govde: malKabulGovdesi, cevap: malKabulCevabi, isle: async ({ db, kullanici, govde, denetimEki }) => {
    if (!islemVarMi(kullanici, 'stok.giris') && !yalnizFasonDonusuMu(govde)) throw yetkiYok(FASON_DONUS_YETKI_DISI);
    s.eksiOnayiDenetle(kullanici, govde);
    const c = await s.malKabulYap(db, kullanici, govde, denetimEki);
    // 3091 a: form taslaktan devam ettiyse taslak aynı işlemde silinir; aynı teslim taslaktan ikinci kez yapılamaz.
    if (govde.taslakSil === true) await s.teslimdeTaslagiSil(db, kullanici);
    return c;
  } }),
  // 3087 a, 3091 a: yarım kalan mal kabul; yalnız kişinin kendi taslağı.
  uc({ yontem: 'GET', yol: '/stok/mal-kabul-taslagi', yetki: 'stok.giris', cevap: malKabulTaslagiCevabi, isle: ({ db, kullanici }) => s.malKabulTaslagi(db, kullanici) }),
  // Taslak 2 sn'de bir kaydedilir; gövdesi teslimde mal kabul kaydına zaten girer, deftere ikinci kopya gerekmez.
  uc({ yontem: 'POST', tekrarKorumali: true, yol: '/stok/mal-kabul-taslagi/kaydet', yetki: 'stok.giris', denetim: 'govdesiz', govde: malKabulTaslagiKaydetGovdesi, cevap: malKabulTaslagiKaydetCevabi,
    isle: ({ db, kullanici, govde }) => s.malKabulTaslagiKaydet(db, kullanici, govde) }),
  uc({ yontem: 'POST', tekrarKorumali: true, yol: '/stok/mal-kabul-taslagi/sil', yetki: 'stok.giris', govde: malKabulTaslagiSilGovdesi, cevap: z.object({ silindi: z.boolean() }),
    isle: ({ db, kullanici, govde }) => s.malKabulTaslagiSil(db, kullanici, govde) }),
  // Kart #1124: satın alma siparişinin irsaliye satırı.
  uc({ yontem: 'GET', yol: '/stok/siparis-irsaliyeleri', yetki: SON_PARTI_OKUMA, sorgu: siparisIrsaliyeleriSorgusu, cevap: siparisIrsaliyeleriCevabi,
    isle: ({ db, sorgu }) => s.siparisIrsaliyeleri(db, sorgu.siparisSatirlari) }),
  uc({ yontem: 'GET', yol: '/stok/mal-kabuller', yetki: OKUMA, sorgu: malKabullerSorgusu, cevap: malKabullerCevabi, isle: ({ db, sorgu }) => s.malKabulListesi(db, sorgu) }),
  // 3063: irsaliye belgesi. Okuma stoğu gören ve satın alma (3057 a, siparişin irsaliyesi gibi); ekleme ve kaldırma mal kabul yapabilen (3058 c).
  uc({ yontem: 'GET', yol: '/stok/mal-kabuller/:id/irsaliyeler', yetki: SON_PARTI_OKUMA, parametre: irsaliyeParametresi, cevap: irsaliyeBelgeleriCevabi, isle: ({ db, parametre }) => s.irsaliyeBelgeleri(db, parametre.id) }),
  uc({ yontem: 'GET', yol: '/stok/mal-kabuller/:id/irsaliyeler/:belgeId', yetki: SON_PARTI_OKUMA, parametre: irsaliyeBelgeParametresi, cevap: ikiliCevap, isle: ({ db, parametre }) => s.irsaliyeDosyasi(db, parametre.id, parametre.belgeId) }),
  uc({ yontem: 'POST', tekrarKorumali: true, yol: '/stok/mal-kabuller/:id/irsaliye-ekle', yetki: 'stok.giris', parametre: irsaliyeParametresi, govde: irsaliyeEkleGovdesi, cevap: irsaliyeBelgeleriCevabi,
    isle: ({ db, kullanici, parametre, govde, denetimEki }) => s.irsaliyeEkle(db, kullanici, parametre.id, govde, denetimEki) }),
  uc({ yontem: 'POST', tekrarKorumali: true, yol: '/stok/mal-kabuller/:id/irsaliyeler/:belgeId/kaldir', yetki: 'stok.giris', parametre: irsaliyeBelgeParametresi, cevap: irsaliyeBelgeleriCevabi,
    isle: ({ db, parametre, denetimEki }) => s.irsaliyeKaldir(db, parametre.id, parametre.belgeId, denetimEki) }),
  uc({ yontem: 'GET', yol: '/stok/mal-kabuller/:id', yetki: OKUMA, parametre: kimlikParametresi, cevap: malKabulAyrintiCevabi, isle: ({ db, kullanici, parametre }) => s.malKabulAyrintisi(db, kullanici, parametre.id) }),
  // 4827: siparişten fazla gelen kalemin hareketleri ve "Fazla doğru". Ayrıntı sipariş no'sunu ve tedarikçiyi gösterir, onları gören okur; kabul
  // etmek belge düzeltmekle aynı karardır (fazla ya düzeltilir ya doğrulanır), yetkisi de odur.
  uc({ yontem: 'GET', yol: '/stok/fazla', yetki: FAZLA_OKUMA, sorgu: fazlaSorgusu, cevap: fazlaAyrintisiCevabi, isle: ({ db, sorgu }) => s.fazlaAyrintisi(db, sorgu) }),
  uc({ yontem: 'POST', tekrarKorumali: true, yol: '/stok/fazla/dogru', yetki: 'stok.geri-al', govde: fazlaDogruGovdesi, cevap: fazlaAyrintisiCevabi, isle: ({ db, kullanici, govde }) => s.fazlaDogru(db, kullanici.id, govde) }),
  uc({ yontem: 'GET', yol: '/stok/mal-kabul-satirlari', yetki: OKUMA, sorgu: malKabulSatirlariSorgusu, cevap: malKabulSatirlariCevabi, isle: ({ db, kullanici, sorgu }) => s.malKabulSatirListesi(db, kullanici, sorgu) }),
  // Düzeltme hareketleri ters çevirir: geri alma işlemiyle korunur (DEP-53).
  uc({ yontem: 'POST', tekrarKorumali: true, kilitlenmedeYinele: true, yol: '/stok/mal-kabuller/:id/duzelt', yetki: 'stok.geri-al', parametre: kimlikParametresi, govde: malKabulDuzeltGovdesi, cevap: malKabulCevabi, isle: ({ db, kullanici, parametre, govde, denetimEki }) => { s.eksiOnayiDenetle(kullanici, govde); return s.malKabulDuzelt(db, kullanici, parametre.id, govde, denetimEki); } }),
  // 3129 (3134 a): başlangıç stoğu. Denetle yazmaz; ekran her düzeltmede çağırır, gövde 2000 satıra kadardır: deftere yalnız satır sayısı ve dosya özeti girer (3150 a).
  // Stok modülünün her POST'u gibi tekrar korumalıdır (ADR 0025 kural 5). Yükleme tek seferdir: gövde deftere tam girer.
  uc({ yontem: 'POST', tekrarKorumali: true, yol: '/stok/baslangic-stogu/denetle', yetki: 'stok.giris', denetim: 'govdesiz', govde: baslangicDenetleGovdesi, cevap: baslangicDenetleCevabi,
    denetimOzeti: (g) => ({ satirSayisi: g.satirlar.length, dosyaOzeti: g.dosyaOzeti ?? null }),
    isle: ({ db, govde }) => s.baslangicDenetle(db, govde) }),
  uc({ yontem: 'POST', kilitlenmedeYinele: true, tekrarKorumali: true, yol: '/stok/baslangic-stogu', yetki: 'stok.giris', govde: baslangicYukleGovdesi,
    cevap: baslangicYukleCevabi, isle: ({ db, kullanici, govde }) => s.baslangicYukle(db, kullanici, govde) }),
  uc({ yontem: 'GET', yol: '/stok/baslangic-stogu/:id/geri-alma', yetki: OKUMA, parametre: kimlikParametresi, cevap: baslangicGeriAlmaDurumu,
    isle: ({ db, parametre }) => s.baslangicGeriAlmaDurumu(db, parametre.id) }),
  uc({ yontem: 'POST', kilitlenmedeYinele: true, tekrarKorumali: true, yol: '/stok/baslangic-stogu/:id/geri-al', yetki: 'stok.geri-al', parametre: kimlikParametresi, cevap: malKabulCevabi,
    isle: ({ db, kullanici, parametre }) => s.baslangicGeriAl(db, kullanici, parametre.id) }),
  // 4596 b: depo açılış sayımı. Sayan stok.sayim ile oturum açar, palet satırı yazar ve iptal eder; cevapta Logo miktarı yoktur (M9).
  uc({ yontem: 'GET', yol: '/stok/acilis-sayimlari', yetki: 'stok.sayim', cevap: acilisSayimlariCevabi, isle: ({ db }) => s.acilisSayimlari(db) }),
  uc({ yontem: 'GET', yol: '/stok/acilis-sayimlari/:id/logo-farki', yetki: 'stok.sayim-onayla', parametre: kimlikParametresi, cevap: acilisLogoFarkiCevabi,
    isle: ({ db, parametre }) => s.acilisLogoFarkiOku(db, parametre.id) }),
  // 4596 D5: bitir yalnız sayım onaylayanın (sayan bitiremez); özet aynı planı gösterir.
  uc({ yontem: 'GET', yol: '/stok/acilis-sayimlari/:id/bitir-ozeti', yetki: 'stok.sayim-onayla', parametre: kimlikParametresi, cevap: acilisBitirOzetiCevabi,
    isle: ({ db, parametre }) => s.acilisBitirOzeti(db, parametre.id) }),
  uc({ yontem: 'POST', kilitlenmedeYinele: true, tekrarKorumali: true, yol: '/stok/acilis-sayimlari/:id/bitir', yetki: 'stok.sayim-onayla', parametre: kimlikParametresi,
    cevap: acilisBitirCevabi, isle: ({ db, kullanici, parametre }) => s.acilisSayimiBitir(db, kullanici, parametre.id) }),
  // 4614 madde 6: iptal yalnız sayım onaylayanın; geri alınamaz. Özet geri alınacak paletleri ve iptali durduranları gösterir.
  uc({ yontem: 'GET', yol: '/stok/acilis-sayimlari/:id/iptal-ozeti', yetki: 'stok.sayim-onayla', parametre: kimlikParametresi, cevap: acilisIptalOzetiCevabi,
    isle: ({ db, parametre }) => s.acilisIptalOzeti(db, parametre.id) }),
  uc({ yontem: 'POST', kilitlenmedeYinele: true, tekrarKorumali: true, yol: '/stok/acilis-sayimlari/:id/iptal', yetki: 'stok.sayim-onayla', parametre: kimlikParametresi,
    cevap: acilisIptalCevabi, isle: async ({ db, kullanici, parametre, denetimEki }) => {
      const r = await s.acilisSayimiIptal(db, kullanici, parametre.id);
      denetimEki([{ sayim: parametre.id, geriAlinan: r.geriAlinan, kapanan: r.kapanan, tekrar: r.tekrar }]);
      return r;
    } }),
  // 4596 M7: sayımdan gelen onay bekleyen kartlar ve var olan kartla birleştirme; kart onayı yetkisiyle (birleştirme taslak kartı iptal eder).
  uc({ yontem: 'GET', yol: '/stok/acilis-taslak-kartlari', yetki: 'malzemeler.onayla', cevap: acilisTaslakKartlariCevabi, isle: ({ db }) => s.acilisTaslakKartlari(db) }),
  uc({ yontem: 'POST', kilitlenmedeYinele: true, tekrarKorumali: true, yol: '/stok/acilis-taslak-kartlari/:id/birlestir', yetki: 'malzemeler.onayla', parametre: kimlikParametresi,
    govde: acilisBirlestirGovdesi, cevap: acilisBirlestirCevabi,
    isle: async ({ db, kullanici, parametre, govde, denetimEki }) => {
      const r = await s.acilisKartiBirlestir(db, kullanici, parametre.id, govde.hedefMalzemeId);
      denetimEki([{ taslakKart: parametre.id, hedefKart: govde.hedefMalzemeId, tasinan: r.tasinan, yazilan: r.yazilan }]);
      return r;
    } }),
  uc({ yontem: 'GET', yol: '/stok/acilis-kartlari', yetki: 'stok.sayim', sorgu: acilisKartSorgusu, cevap: acilisKartlariCevabi, isle: ({ db, sorgu }) => s.acilisKartlari(db, sorgu.q) }),
  uc({ yontem: 'POST', kilitlenmedeYinele: true, tekrarKorumali: true, yol: '/stok/acilis-sayimlari', yetki: 'stok.sayim', govde: acilisAcGovdesi, cevap: acilisSayimiCevabi,
    isle: ({ db, kullanici, govde }) => s.acilisSayimiAc(db, kullanici, govde) }),
  uc({ yontem: 'GET', yol: '/stok/acilis-yerleri', yetki: 'stok.sayim', sorgu: acilisYerSorgusu, cevap: acilisYerleriCevabi, isle: ({ db, sorgu }) => s.acilisYerleri(db, sorgu.q) }),
  uc({ yontem: 'GET', yol: '/stok/acilis-sayimlari/:id/konumlar', yetki: 'stok.sayim', parametre: kimlikParametresi, sorgu: acilisKonumSorgusu, cevap: araCevabi,
    isle: ({ db, parametre, sorgu }) => s.acilisKonumlari(db, parametre.id, sorgu.q) }),
  uc({ yontem: 'GET', yol: '/stok/acilis-sayimlari/:id', yetki: 'stok.sayim', parametre: kimlikParametresi, sorgu: acilisSatirSorgusu, cevap: acilisSayimiCevabi,
    isle: ({ db, kullanici, parametre, sorgu }) => s.acilisSayimiOku(db, parametre.id, sorgu, kullanici) }),
  // 4596 M8 tekrar sayım: onaylayan ister, karar verir ve kapatır; sayan (ilk sayan olmayan) kör sayar. Liste sayana miktar döndürmez.
  uc({ yontem: 'GET', yol: '/stok/acilis-sayimlari/:id/tekrarlar', yetki: 'stok.sayim', parametre: kimlikParametresi, cevap: acilisTekrarlariCevabi,
    isle: async ({ db, kullanici, parametre }) => ({ tekrarlar: await s.acilisTekrarlari(db, kullanici, parametre.id) }) }),
  uc({ yontem: 'POST', kilitlenmedeYinele: true, tekrarKorumali: true, yol: '/stok/acilis-sayimi-satirlari/:id/tekrar-say', yetki: 'stok.sayim-onayla', parametre: kimlikParametresi,
    cevap: acilisTekrarCevabi, isle: ({ db, kullanici, parametre }) => s.acilisTekrarIste(db, kullanici, parametre.id) }),
  uc({ yontem: 'POST', kilitlenmedeYinele: true, tekrarKorumali: true, yol: '/stok/acilis-tekrarlari/:id/say', yetki: 'stok.sayim', parametre: kimlikParametresi,
    govde: acilisTekrarSayGovdesi, cevap: acilisTekrarCevabi, isle: ({ db, kullanici, parametre, govde }) => s.acilisTekrarSay(db, kullanici, parametre.id, govde.miktar) }),
  uc({ yontem: 'POST', kilitlenmedeYinele: true, tekrarKorumali: true, yol: '/stok/acilis-tekrarlari/:id/karar', yetki: 'stok.sayim-onayla', parametre: kimlikParametresi,
    govde: acilisTekrarKararGovdesi, cevap: acilisTekrarCevabi, isle: ({ db, kullanici, parametre, govde }) => s.acilisTekrarKarar(db, kullanici, parametre.id, govde.secim) }),
  uc({ yontem: 'POST', kilitlenmedeYinele: true, tekrarKorumali: true, yol: '/stok/acilis-tekrarlari/:id/kapat', yetki: 'stok.sayim-onayla', parametre: kimlikParametresi,
    cevap: acilisTekrarCevabi, isle: ({ db, kullanici, parametre }) => s.acilisTekrarKapat(db, kullanici, parametre.id) }),
  uc({ yontem: 'POST', kilitlenmedeYinele: true, tekrarKorumali: true, yol: '/stok/acilis-sayimlari/:id/satirlar', yetki: 'stok.sayim', parametre: kimlikParametresi,
    govde: acilisSatirGovdesi, cevap: acilisSatirCevabi, isle: ({ db, kullanici, parametre, govde }) => s.acilisSatiriYaz(db, kullanici, parametre.id, govde) }),
  uc({ yontem: 'POST', kilitlenmedeYinele: true, tekrarKorumali: true, yol: '/stok/acilis-sayimi-satirlari/:id/iptal', yetki: 'stok.sayim', parametre: kimlikParametresi,
    cevap: acilisSatirCevabi, isle: ({ db, kullanici, parametre }) => s.acilisSatiriIptal(db, kullanici, parametre.id) }),
  uc({ yontem: 'POST', kilitlenmedeYinele: true, tekrarKorumali: true, yol: '/stok/uretim-girisi', yetki: 'stok.giris', govde: uretimGirisiGovdesi, cevap: hareketCevabi, isle: ({ db, kullanici, govde }) => s.uretimGirisi(db, kullanici.id, govde) }),

  // Emir tamamlama: bitmiş emrin kalan sarfı ve çıktısı tek komutla (EK "Stok ve tamamlama"). Komut çıkış yetkisini ayrıca ister.
  uc({ yontem: 'GET', yol: '/stok/uretim-emirleri/:id/tamamlama', yetki: OKUMA, parametre: kimlikParametresi, cevap: emirTamamlamaCevabi, isle: ({ db, parametre }) => s.emirTamamlamaOku(db, parametre.id) }),
  uc({ yontem: 'POST', kilitlenmedeYinele: true, tekrarKorumali: true, yol: '/stok/uretim-emirleri/:id/tamamla', yetki: 'stok.giris', parametre: kimlikParametresi, govde: emirTamamlaGovdesi, cevap: hareketCevabi, isle: ({ db, kullanici, parametre, govde }) => s.emirTamamla(db, kullanici, parametre.id, govde) }),

  // 4592: kabul alanındaki lotun bakiye satırı rafa; kalite durumu korunur, eksiye düşmez (eksi onayı yok).
  uc({ yontem: 'GET', yol: '/stok/rafa-yerlestir/:id', yetki: 'stok.transfer', parametre: kimlikParametresi, cevap: rafaYerlestirCevabi, isle: ({ db, parametre }) => s.rafaYerlestirBilgisi(db, parametre.id) }),
  // 4682: aynı lotu bekleyen emirler; teslim var olan malzeme isteği ve teslim uçlarıyla yapılır.
  uc({ yontem: 'GET', yol: '/stok/uretime-ver/:id', yetki: 'stok.transfer', parametre: kimlikParametresi, cevap: uretimeVerCevabi, isle: ({ db, parametre }) => uretimeVerBilgisi(db, parametre.id) }),
  // 4746: depodaki emir parçası sıradaki adımın istasyonuna; hedefi sunucu rotadan bulur. Komut stok.istek yetkisini ayrıca ister.
  uc({ yontem: 'GET', yol: '/stok/parca-hazirla/:id', yetki: 'stok.transfer', parametre: kimlikParametresi, sorgu: parcaHazirlaSorgusu, cevap: parcaHazirlaCevabi, isle: ({ db, parametre, sorgu }) => parcaHazirlaBilgisi(db, parametre.id, sorgu.emir) }),
  uc({ yontem: 'POST', kilitlenmedeYinele: true, tekrarKorumali: true, yol: '/stok/parca-hazirla', yetki: 'stok.transfer', govde: parcaHazirlaGovdesi, cevap: teslimCevabi, isle: ({ db, kullanici, govde }) => parcaHazirla(db, kullanici, govde) }),
  uc({ yontem: 'POST', kilitlenmedeYinele: true, tekrarKorumali: true, yol: '/stok/rafa-yerlestir', yetki: 'stok.transfer', govde: rafaYerlestirGovdesi, cevap: hareketCevabi, isle: ({ db, kullanici, govde }) => s.rafaYerlestir(db, kullanici.id, govde) }),
  uc({ yontem: 'POST', kilitlenmedeYinele: true, tekrarKorumali: true, yol: '/stok/tasima', yetki: 'stok.transfer', govde: tasimaGovdesi, cevap: hareketCevabi, isle: async ({ db, kullanici, govde }) => { s.eksiOnayiDenetle(kullanici, govde); await s.cikistaGoturuleniSor(db, govde.kaynakKonumId, govde); return s.tasimaYap(db, kullanici.id, govde); } }),
  // Statülü malzemenin emre ayrılması: statü değiştirme yetkisiyle (müdür; kullanıcı kararı 15.10, yeni yetki yok).
  uc({ yontem: 'POST', kilitlenmedeYinele: true, tekrarKorumali: true, yol: '/stok/rezerve-et', yetki: 'stok.statu-degistir', govde: rezerveEtGovdesi, cevap: rezervelerCevabi, isle: ({ db, kullanici, govde }) => s.rezerveEt(db, kullanici.id, govde) }),
  uc({ yontem: 'GET', yol: '/stok/sahipsiz-statulu', yetki: OKUMA, cevap: sahipsizStatuluCevabi, isle: ({ db }) => s.sahipsizStatuluStoklar(db) }),
  uc({ yontem: 'GET', yol: '/stok/statulu-karsilastirma', yetki: OKUMA, cevap: statuluKarsilastirmaCevabi, isle: ({ db, kullanici }) => statuluKarsilastirma(db, kullanici) }),
  // 4985: bitmiş işten artan parça ve onayla başka işe geçişi.
  uc({ yontem: 'GET', yol: '/stok/artan-parcalar', yetki: OKUMA, cevap: artanParcalarCevabi, isle: ({ db }) => s.artanParcalar(db) }),
  uc({ yontem: 'GET', yol: '/stok/artan-parcalar/hedefler', yetki: 'stok.artan-ver', sorgu: artanHedefleriSorgusu, cevap: artanHedefleriCevabi, isle: ({ db, sorgu }) => s.artanHedefleri(db, sorgu) }),
  uc({ yontem: 'POST', kilitlenmedeYinele: true, tekrarKorumali: true, yol: '/stok/artan-parcalar/ver', yetki: 'stok.artan-ver', govde: artanVerGovdesi, cevap: artanVerCevabi, isle: ({ db, kullanici, govde }) => s.artaniVer(db, kullanici.id, govde) }),
  uc({ yontem: 'POST', kilitlenmedeYinele: true, tekrarKorumali: true, yol: '/stok/artan-parcalar/onay-iste', yetki: 'stok.istek', govde: artanOnayiIsteGovdesi, cevap: isMalzemeleriCevabi, isle: ({ db, kullanici, govde }) => s.artanOnayiIste(db, kullanici, govde) }),
  uc({ yontem: 'POST', kilitlenmedeYinele: true, tekrarKorumali: true, yol: '/stok/artan-devirleri/:id/geri-al', yetki: 'stok.artan-ver', parametre: kimlikParametresi, cevap: artanVerCevabi, isle: ({ db, kullanici, parametre }) => s.artanDevriGeriAl(db, kullanici.id, parametre.id) }),
  uc({ yontem: 'POST', kilitlenmedeYinele: true, tekrarKorumali: true, yol: '/stok/rezerve-kaldir', yetki: 'stok.statu-degistir', govde: rezerveKaldirGovdesi, cevap: rezervelerCevabi, isle: ({ db, kullanici, govde }) => s.rezerveKaldir(db, kullanici.id, govde) }),
  uc({ yontem: 'POST', kilitlenmedeYinele: true, tekrarKorumali: true, yol: '/stok/statu-degistir', yetki: 'stok.statu-degistir', govde: statuDegistirGovdesi, cevap: hareketCevabi, isle: ({ db, kullanici, govde }) => s.statuDegistir(db, kullanici.id, govde) }),
  uc({ yontem: 'POST', kilitlenmedeYinele: true, tekrarKorumali: true, yol: '/stok/cikis', yetki: 'stok.cikis', govde: cikisGovdesi, cevap: hareketCevabi, isle: async ({ db, kullanici, govde }) => { s.eksiOnayiDenetle(kullanici, govde); s.sktOnayiDenetle(kullanici, govde); await s.cikistaGoturuleniSor(db, govde.konumId, govde); return s.elleCikisYap(db, kullanici.id, govde); } }),
  // Depo sevk (944, 962 a): sevkiyatın tetiklediği gidişin son çıkışı; gelişler mal kabul satırıyla (sevkKalemiId) kapanır.
  uc({ yontem: 'GET', yol: '/stok/depo-sevk', yetki: { biri: ['stok.cikis', 'stok.giris'] }, cevap: depoSevkCevabi, isle: ({ db }) => s.depoSevkListesi(db) }),
  uc({ yontem: 'POST', kilitlenmedeYinele: true, tekrarKorumali: true, yol: '/stok/depo-sevk/:id/cikis', yetki: 'stok.cikis', parametre: kimlikParametresi, govde: depoCikisGovdesi, cevap: depoCikisCevabi,
    isle: ({ db, kullanici, parametre, govde, gunluk }) => s.depoCikisiYap(db, kullanici.id, parametre.id, govde, gunluk, { teslimAlir: islemVarMi(kullanici, 'stok.transfer') }) }),
  // 5416: araç planını beklemeden gönderim; bilgi pencerenin açılışıdır. Yalnız bırakabilen kişi (stok.transfer) bugünkü bırakma ucunu kullanır.
  uc({ yontem: 'GET', yol: '/stok/depo-gonderim', yetki: { biri: ['stok.cikis', 'stok.transfer'] }, sorgu: depoGonderimSorgusu, cevap: depoGonderimBilgisi, isle: ({ db, kullanici, sorgu }) => s.depoGonderimBilgisiOku(db, sorgu, islemVarMi(kullanici, 'stok.transfer')) }),
  uc({ yontem: 'POST', kilitlenmedeYinele: true, tekrarKorumali: true, yol: '/stok/depo-gonderim', yetki: 'stok.cikis', govde: depoGonderimGovdesi, cevap: depoCikisCevabi,
    isle: ({ db, kullanici, govde, gunluk }) => s.depodanGonder(db, { kisiId: kullanici.id, yetkili: (i) => islemVarMi(kullanici, i) }, govde, gunluk) }),
  uc({ yontem: 'POST', kilitlenmedeYinele: true, tekrarKorumali: true, yol: '/stok/depo-gonderim/aracla', yetki: 'stok.cikis', govde: araclaGonderimGovdesi, cevap: araclaGonderimCevabi,
    isle: ({ db, kullanici, govde, gunluk }) => s.araclaGonder(db, { kisiId: kullanici.id, yetkili: (i) => islemVarMi(kullanici, i) }, govde, gunluk) }),
  uc({ yontem: 'POST', kilitlenmedeYinele: true, tekrarKorumali: true, yol: '/stok/depo-sevk/:id/geri-al', yetki: 'stok.geri-al', parametre: kimlikParametresi, cevap: depoCikisCevabi, isle: ({ db, kullanici, parametre }) => s.depoCikisiniGeriAlYap(db, kullanici.id, parametre.id) }),
  // 4731: üretim emri olmayan parçanın fasona gönderimi ve firmada hurda ya da kayıp; dönüş mal kabulle yazılır, çıkış kalemin geri almasıyla döner.
  uc({ yontem: 'GET', yol: '/stok/emirsiz-fason/secenekler', yetki: 'stok.transfer', sorgu: emirsizFasonSecenekleriSorgusu, cevap: emirsizFasonSecenekleriCevabi,
    isle: ({ db, sorgu }) => s.emirsizFasonSecenekleri(db, sorgu.malzemeId) }),
  uc({ yontem: 'POST', kilitlenmedeYinele: true, tekrarKorumali: true, yol: '/stok/emirsiz-fason', yetki: 'stok.transfer', govde: emirsizFasonGovdesi, cevap: emirsizFasonCevabi,
    isle: ({ db, kullanici, govde }) => s.emirsizFasonGonder(db, kullanici.id, govde) }),
  uc({ yontem: 'POST', kilitlenmedeYinele: true, tekrarKorumali: true, yol: '/stok/depo-sevk/:id/hurda', yetki: 'stok.cikis', parametre: kimlikParametresi, govde: fasonHurdaGovdesi, cevap: fasonHurdaCevabi,
    isle: ({ db, kullanici, parametre, govde }) => s.fasondaHurda(db, kullanici.id, parametre.id, govde) }),
  uc({ yontem: 'POST', kilitlenmedeYinele: true, tekrarKorumali: true, yol: '/stok/fason-hurda/:id/geri-al', yetki: 'stok.geri-al', parametre: kimlikParametresi, cevap: fasonHurdaCevabi,
    isle: ({ db, kullanici, parametre }) => s.fasondaHurdayiGeriAl(db, kullanici.id, parametre.id) }),
  uc({ yontem: 'POST', kilitlenmedeYinele: true, tekrarKorumali: true, yol: '/stok/sayim', yetki: 'stok.sayim', govde: sayimGovdesi, cevap: sayimCevabi, isle: async ({ db, kullanici, govde, gunluk }) => { await s.sayimdaGoturuleniSor(db, govde); return s.sayimYap(db, kullanici, govde, gunluk); } }),
  // Sayım farkı onayı (1279 a, 1691 teyit): sayan görür, onay yetkilisi onaylar ya da reddeder (`stok.sayim-dort-goz` açıkken
  // yalnız sayandan başka kişi; 4745); eşiği müdür değiştirir.
  uc({ yontem: 'GET', yol: '/stok/sayim-farklari', yetki: { biri: ['stok.sayim-onayla', 'stok.sayim'] }, cevap: sayimFarklariCevabi, isle: ({ db }) => s.sayimFarklari(db) }),
  uc({ yontem: 'POST', kilitlenmedeYinele: true, tekrarKorumali: true, yol: '/stok/sayim-farklari/:id/onayla', yetki: 'stok.sayim-onayla', parametre: kimlikParametresi, govde: sayimFarkiOnayGovdesi, cevap: sayimFarklariCevabi, isle: ({ db, kullanici, parametre, govde, gunluk }) => s.sayimFarkiOnayla(db, kullanici.id, parametre.id, govde, gunluk) }),
  uc({ yontem: 'POST', kilitlenmedeYinele: true, tekrarKorumali: true, yol: '/stok/sayim-farklari/:id/reddet', yetki: 'stok.sayim-onayla', parametre: kimlikParametresi, govde: sayimFarkiRedGovdesi, cevap: sayimFarklariCevabi, isle: ({ db, kullanici, parametre, govde, gunluk }) => s.sayimFarkiReddet(db, kullanici.id, parametre.id, govde, gunluk) }),
  // Sayım ve düzeltme (3417 a): kartı sıfırla onaya gönderir (stok değişmez), seçilenler ayrı ara kayıtlarda onaylanır, son düzeltmeler okunur.
  uc({ yontem: 'GET', yol: '/stok/malzemeler/:id/sifirlama', yetki: 'stok.sayim', parametre: kimlikParametresi, cevap: sifirlamaAdaylariCevabi, isle: ({ db, parametre }) => s.sifirlamaAdaylari(db, parametre.id) }),
  uc({ yontem: 'POST', kilitlenmedeYinele: true, tekrarKorumali: true, yol: '/stok/sifirla', yetki: 'stok.sayim', govde: sifirlamaGovdesi, cevap: sifirlamaCevabi, isle: ({ db, kullanici, govde, gunluk }) => s.sifirla(db, kullanici.id, govde, gunluk) }),
  uc({ yontem: 'POST', kilitlenmedeYinele: true, tekrarKorumali: true, yol: '/stok/sayim-farklari/toplu-onayla', yetki: 'stok.sayim-onayla', govde: topluSayimOnayGovdesi, cevap: topluSayimOnayCevabi, isle: ({ db, kullanici, govde, gunluk }) => s.sayimFarklariniOnayla(db, kullanici.id, govde, gunluk) }),
  uc({ yontem: 'GET', yol: '/stok/sayim-listesi', yetki: { biri: ['stok.sayim', 'stok.sayim-onayla'] }, cevap: sayimListesiCevabi, isle: ({ db, kullanici }) => sayimListesi(db, kullanici) }),
  uc({ yontem: 'GET', yol: '/stok/sayim-duzeltmeleri', yetki: { biri: ['stok.sayim', 'stok.sayim-onayla'] }, sorgu: sonDuzeltmelerSorgusu, cevap: sonDuzeltmelerCevabi, isle: ({ db, sorgu }) => s.sonDuzeltmeler(db, sorgu.gun, sorgu.malzemeId ?? null) }),
  // Gece defter karşılaştırması (1692 a): son turun farkları; eksi bakiye onayı gibi müdürün tutarlılık işidir.
  // 5515: Kalite Merkezi ve Defter farkları aynı listeyi okur; ikisinden birini açabilen görür.
  uc({ yontem: 'GET', yol: '/stok/bakilacak-isler', yetki: { biri: ['kalite-merkezi.oku', 'stok.eksi-onayla'] }, cevap: bakilacakIslerCevabi, isle: ({ db }) => bakilacakIsler(db) }),
  uc({ yontem: 'GET', yol: '/stok/defter-farklari', yetki: 'stok.eksi-onayla', cevap: defterFarklariCevabi, isle: ({ db }) => s.defterFarklariSayfasi(db) }),
  uc({ yontem: 'POST', tekrarKorumali: true, yol: '/stok/defter-farklari/denetle', yetki: 'stok.eksi-onayla', cevap: defterDenetimiCevabi, isle: ({ db }) => s.defterDenetle(db) }),
  uc({ yontem: 'POST', tekrarKorumali: true, yol: '/stok/depolar/:id/sayim-esigi', yetki: 'stok.sayim-onayla', parametre: kimlikParametresi, govde: sayimEsigiGovdesi, cevap: sayimFarklariCevabi, isle: ({ db, parametre, govde }) => s.sayimEsigiDegistir(db, parametre.id, govde) }),
  uc({ yontem: 'POST', kilitlenmedeYinele: true, tekrarKorumali: true, yol: '/stok/hareketler/geri-al', yetki: 'stok.geri-al', govde: topluGeriAlGovdesi, cevap: hareketCevabi, isle: ({ db, kullanici, govde }) => { s.eksiOnayiDenetle(kullanici, govde); return s.topluGeriAl(db, kullanici.id, govde); } }),
  // 5464: fason dönüşünde verilen "malzemesi düşsün mü" cevabının sonradan düzeltilmesi.
  uc({ yontem: 'POST', tekrarKorumali: true, kilitlenmedeYinele: true, yol: '/stok/hareketler/:id/fason-malzemesi', yetki: 'stok.geri-al', parametre: kimlikParametresi, govde: fasonMalzemesiDuzeltGovdesi, cevap: hareketCevabi, isle: ({ db, kullanici, parametre, govde }) => s.fasonMalzemesiDuzelt(db, kullanici.id, parametre.id, govde) }),
  uc({ yontem: 'POST', kilitlenmedeYinele: true, yol: '/stok/hareketler/:id/geri-al', yetki: 'stok.geri-al', parametre: kimlikParametresi, govde: geriAlGovdesi, cevap: hareketCevabi, isle: ({ db, kullanici, parametre, govde }) => { s.eksiOnayiDenetle(kullanici, govde); return s.geriAl(db, kullanici.id, parametre.id, govde); } }),
  uc({ yontem: 'POST', tekrarKorumali: true, kilitlenmedeYinele: true, yol: '/stok/hareketler/:id/baska-yere', yetki: 'stok.geri-al', parametre: kimlikParametresi, govde: akisBaskaYereGovdesi, cevap: teslimCevabi, isle: ({ db, kullanici, parametre, govde }) => { s.eksiOnayiDenetle(kullanici, govde); return s.akisTeslimiBaskaYere(db, kullanici, parametre.id, govde); } }),
  // 4500: üretim akışından düzeltme. Hareket: ters + doğrusu tek işlemde (stok.geri-al; taşımada stok.transfer ya da akış teslimiyse
  // stok.istek servis içinde); yoldaki teslim: geri çek ya da hedefi düzelt (stok.istek, gönderen).
  uc({ yontem: 'GET', yol: '/stok/akis-duzelt/yerler', yetki: OKUMA, sorgu: akisDuzeltYerleriSorgusu, cevap: akisDuzeltYerleriCevabi, isle: ({ db, kullanici, sorgu }) => s.akisDuzeltYerleri(db, kullanici, sorgu) }),
  uc({ yontem: 'POST', tekrarKorumali: true, kilitlenmedeYinele: true, yol: '/stok/hareketler/:id/akis-duzelt', yetki: 'stok.geri-al', parametre: kimlikParametresi, govde: akisDuzeltGovdesi, cevap: hareketCevabi, isle: ({ db, kullanici, parametre, govde }) => { s.eksiOnayiDenetle(kullanici, govde); return s.akisHareketiDuzelt(db, kullanici, parametre.id, govde); } }),
  uc({ yontem: 'POST', tekrarKorumali: true, kilitlenmedeYinele: true, yol: '/stok/teslimler/:id/akis-duzelt', yetki: 'stok.istek', parametre: kimlikParametresi, govde: akisDuzeltGovdesi, cevap: hareketCevabi, isle: ({ db, kullanici, parametre, govde }) => { s.eksiOnayiDenetle(kullanici, govde); return s.akisTeslimiDuzelt(db, kullanici, parametre.id, govde); } }),
  uc({ yontem: 'GET', yol: '/stok/hareketler', yetki: ROTA_STOK_OKUMA, sorgu: hareketlerSorgusu, cevap: hareketlerCevabi, isle: ({ db, sorgu }) => s.hareketListesi(db, sorgu) }),

  // Okut ve sepet. Sepet kişinindir; teslim tek işlemde fiş yazar (DEP-40). Konuma teslim taşımadır, stoktan düşme çıkıştır.
  uc({ yontem: 'GET', yol: '/stok/kod-coz', yetki: OKUMA, sorgu: kodCozSorgusu, cevap: kodCozCevabi, isle: ({ db, sorgu }) => s.kodCoz(db, sorgu.kod) }),
  uc({ yontem: 'GET', yol: '/stok/sepet', yetki: 'stok.istek', cevap: sepetCevabi, isle: async ({ db, kullanici }) => s.sepeteTakipEkle(db, kullanici, await s.sepet(db, kullanici.id)) }),
  uc({ yontem: 'POST', tekrarKorumali: true, kilitlenmedeYinele: true, yol: '/stok/sepet/satir-ekle', yetki: 'stok.istek', govde: sepetEkleGovdesi, cevap: sepetCevabi, isle: ({ db, kullanici, govde }) => s.sepeteEkle(db, kullanici, govde) }),
  // Depocunun arabası (4868): başkasının arabasındaki isteği devralma ve götürülecekler listesi depo işidir.
  uc({ yontem: 'POST', tekrarKorumali: true, kilitlenmedeYinele: true, yol: '/stok/sepet/satirlar/:id/devral', yetki: 'stok.transfer', parametre: kimlikParametresi, govde: sepetDevralGovdesi, cevap: sepetCevabi, isle: ({ db, kullanici, parametre, govde }) => s.arabadanDevral(db, kullanici, parametre.id, Number(govde.kisiId)) }),
  uc({ yontem: 'GET', yol: '/stok/goturulecekler', yetki: 'stok.transfer', cevap: goturulecekCevabi, isle: async ({ db, kullanici }) => s.goturulecegeTakipEkle(db, kullanici, await s.goturulecekler(db, kullanici)) }),
  uc({ yontem: 'POST', kilitlenmedeYinele: true, yol: '/stok/sepet/satirlar/:id/degistir', yetki: 'stok.istek', parametre: kimlikParametresi, govde: sepetDegistirGovdesi, cevap: sepetCevabi, isle: ({ db, kullanici, parametre, govde }) => s.sepetSatiriDegistir(db, kullanici.id, parametre.id, govde.miktar) }),
  uc({ yontem: 'POST', yol: '/stok/sepet/satirlar/:id/sil', yetki: 'stok.istek', parametre: kimlikParametresi, cevap: sepetCevabi, isle: ({ db, kullanici, parametre }) => s.sepetSatiriSil(db, kullanici.id, parametre.id) }),
  // Seri liste (1915): kişinin taslağı; Okut panelini açabilen herkes. Okuma da kişiye özeldir.
  uc({ yontem: 'GET', yol: '/stok/seri-listeler', yetki: 'stok.istek', cevap: seriListelerCevabi, isle: ({ db, kullanici }) => s.seriListeler(db, kullanici.id) }),
  uc({ yontem: 'GET', yol: '/stok/seri-listeler/:id', yetki: 'stok.istek', parametre: seriListeParametresi, cevap: seriListeCevabi, isle: ({ db, kullanici, parametre }) => s.seriListeAyrinti(db, kullanici.id, parametre.id) }),
  uc({ yontem: 'POST', tekrarKorumali: true, yol: '/stok/seri-listeler/okutma-ekle', yetki: 'stok.istek', govde: seriEkleGovdesi, cevap: seriListeCevabi, isle: ({ db, kullanici, govde }) => s.seriEkle(db, kullanici.id, govde) }),
  uc({ yontem: 'POST', tekrarKorumali: true, yol: '/stok/seri-listeler/:id/satirlar/:satirId/degistir', yetki: 'stok.istek', parametre: seriSatirParametresi, govde: seriAdetGovdesi, cevap: seriListeCevabi, isle: ({ db, kullanici, parametre, govde }) => s.seriAdetDegistir(db, kullanici.id, parametre.id, parametre.satirId, govde.adet) }),
  uc({ yontem: 'POST', tekrarKorumali: true, yol: '/stok/seri-listeler/:id/satirlar/:satirId/sil', yetki: 'stok.istek', parametre: seriSatirParametresi, cevap: seriListeCevabi, isle: ({ db, kullanici, parametre }) => s.seriSatirSil(db, kullanici.id, parametre.id, parametre.satirId) }),
  uc({ yontem: 'POST', tekrarKorumali: true, yol: '/stok/seri-listeler/:id/islendi', yetki: 'stok.istek', parametre: seriListeParametresi, govde: seriIslendiGovdesi, cevap: seriListeCevabi, isle: ({ db, kullanici, parametre, govde }) => s.seriIslendi(db, kullanici.id, parametre.id, govde.satirIdler) }),
  uc({ yontem: 'POST', tekrarKorumali: true, yol: '/stok/seri-listeler/:id/kapat', yetki: 'stok.istek', parametre: seriListeParametresi, cevap: seriListeCevabi, isle: ({ db, kullanici, parametre }) => s.seriKapat(db, kullanici.id, parametre.id) }),
  // Herkese sepet (Soru 133): sepet kişinindir, her satır kendi hedefine yoldaki teslim olur. Depo taşıması (teslim-et) depo işidir.
  uc({ yontem: 'POST', tekrarKorumali: true, kilitlenmedeYinele: true, yol: '/stok/sepet/gonder', yetki: 'stok.istek', govde: sepetTeslimEtGovdesi, cevap: sepetTeslimEtCevabi, isle: ({ db, kullanici, govde }) => s.sepetGonder(db, kullanici, govde) }),
  uc({ yontem: 'POST', tekrarKorumali: true, kilitlenmedeYinele: true, yol: '/stok/sepet/teslim-et', yetki: 'stok.transfer', govde: teslimGovdesi, cevap: sepetTeslimCevabi, isle: ({ db, kullanici, govde }) => { s.eksiOnayiDenetle(kullanici, govde); return s.teslimEt(db, kullanici.id, govde); } }),
  // Refakat partisi (kart #123): depo lotu okutup emre ayırır, kartı basar; hiç teslimi olmayan kart iptal edilir.
  uc({ yontem: 'POST', tekrarKorumali: true, kilitlenmedeYinele: true, yol: '/stok/refakat-partileri/ac', yetki: 'stok.transfer', govde: refakatPartisiAcGovdesi, cevap: refakatPartisiCevabi, isle: ({ db, kullanici, govde }) => (govde.sepetSatirId === undefined ? s.refakatPartisiAc(db, kullanici.id, govde)
    : s.sepetSatiriniKartaDonustur(db, kullanici.id, { uretimEmriId: govde.uretimEmriId, sepetSatirId: Number(govde.sepetSatirId), adet: govde.adet, receteDisiOnay: govde.receteDisiOnay })) }),
  uc({ yontem: 'GET', yol: '/stok/refakat-partileri/:id', yetki: OKUMA, parametre: kimlikParametresi, cevap: refakatPartisiCevabi, isle: ({ db, parametre }) => s.refakatPartisiOku(db, parametre.id) }),
  uc({ yontem: 'GET', yol: '/stok/refakat-partileri/:id/kart', yetki: OKUMA, parametre: kimlikParametresi, cevap: refakatPartisiKartiCevabi, isle: ({ db, parametre }) => s.refakatPartisiKarti(db, parametre.id) }),
  uc({ yontem: 'GET', yol: '/stok/refakat-partileri/:id/satirlar', yetki: 'stok.istek', parametre: kimlikParametresi, cevap: refakatKartSatirlariCevabi,
    isle: async ({ db, parametre }) => ({ refakat: (await s.refakatPartisiOku(db, parametre.id)).refakat, satirlar: await s.refakatKartSatirlari(db, parametre.id) }) }),
  // Serbest Al (Soru 133): kaynak onayı yok, kaynak taraf itiraz eder; alan kendi istasyonuna alır.
  uc({ yontem: 'POST', tekrarKorumali: true, kilitlenmedeYinele: true, yol: '/stok/refakat-partileri/:id/serbest-al', yetki: 'stok.istek', parametre: kimlikParametresi, govde: kartlaAlGovdesi, cevap: teslimCevabi, isle: ({ db, kullanici, parametre, govde }) => s.kartlaAl(db, kullanici, parametre.id, govde) }),
  // 4404 D6: kartın malzeme akışı (teslim zinciri); /iz ile aynı okuma yetkisi.
  // 4652 D1: kartı okutan operatör (stok.istek) kartın teslim zincirini görür; cevap fiyat ve tutar taşımaz. /iz ve /kart stok okumasında kalır.
  uc({ yontem: 'GET', yol: '/stok/refakat-partileri/:id/akis', yetki: AKIS_OKUMA, parametre: kimlikParametresi, cevap: teslimZinciriCevabi, isle: ({ db, parametre }) => s.refakatTeslimZinciri(db, parametre.id) }),
  uc({ yontem: 'GET', yol: '/stok/refakat-partileri/:id/iz', yetki: OKUMA, parametre: kimlikParametresi, cevap: refakatIziCevabi, isle: ({ db, parametre }) => s.refakatIzi(db, parametre.id) }),
  uc({ yontem: 'POST', tekrarKorumali: true, kilitlenmedeYinele: true, yol: '/stok/refakat-partileri/:id/kol-ac', yetki: 'stok.transfer', parametre: kimlikParametresi, govde: refakatKolAcGovdesi, cevap: refakatPartisiCevabi, isle: ({ db, kullanici, parametre, govde }) => s.refakatKolKartiAc(db, kullanici.id, parametre.id, govde) }),
  uc({ yontem: 'POST', tekrarKorumali: true, kilitlenmedeYinele: true, yol: '/stok/refakat-partileri/:id/lota-bagla', yetki: 'stok.transfer', parametre: kimlikParametresi, govde: refakatLotaBaglaGovdesi, cevap: refakatLotaBaglaCevabi, isle: ({ db, kullanici, parametre, govde }) => s.refakatLotaBagla(db, kullanici.id, parametre.id, govde) }),
  uc({ yontem: 'GET', yol: '/stok/refakat-kartlari', yetki: OKUMA, sorgu: refakatKartlariSorgusu, cevap: refakatKartlariCevabi, isle: ({ db, sorgu }) => s.refakatKartlari(db, sorgu.durum, sorgu.malzemeId ?? null) }),
  // 4620: üretim lotları (numaralı refakat partileri); stoğu okuyan görür.
  uc({ yontem: 'GET', yol: '/stok/uretim-lotlari', yetki: OKUMA, cevap: uretimLotlariCevabi, isle: ({ db }) => s.uretimLotlari(db) }),
  uc({ yontem: 'GET', yol: '/stok/uretim-lotlari/:id/bolme', yetki: 'stok.transfer', parametre: kimlikParametresi, cevap: uretimLotuBolmeCevabi,
    isle: ({ db, parametre }) => s.bolmeOnizleme(db, parametre.id) }),
  // 5500: bölünen işin lotları; planlamacının işi, yetkisi bölmeninkidir. İkinci basış bir şey ayırmaz.
  uc({ yontem: 'GET', yol: '/stok/is-lotlari/:id', yetki: 'uretim-emirleri.bol-birlestir', parametre: kimlikParametresi, cevap: isinLotlariCevabi, isle: ({ db, parametre }) => s.isinLotlari(db, parametre.id) }),
  uc({ yontem: 'POST', tekrarKorumali: true, kilitlenmedeYinele: true, yol: '/stok/is-lotlari/:id/partilere-ayir', yetki: 'uretim-emirleri.bol-birlestir', parametre: kimlikParametresi,
    cevap: lotAyirCevabi, isle: ({ db, kullanici, parametre }) => s.lotuPartilereAyir(db, kullanici.id, parametre.id) }),
  // 4620 D5: elle bölme (Stok Merkezi > Üretim lotları); depo işlemi.
  uc({ yontem: 'POST', tekrarKorumali: true, kilitlenmedeYinele: true, yol: '/stok/uretim-lotlari/:id/bol', yetki: 'stok.transfer', parametre: kimlikParametresi,
    govde: uretimLotuBolGovdesi, cevap: uretimLotuBolCevabi, isle: ({ db, kullanici, parametre, govde }) => s.elleBol(db, kullanici.id, parametre.id, govde) }),
  // 4620 D6: elle birleştirme (aynı emir, aynı döküm, aynı adım; T9) ve lotun soyu.
  uc({ yontem: 'GET', yol: '/stok/uretim-lotlari/birlestirme', yetki: 'stok.transfer', sorgu: uretimLotuBirlesmeSorgusu, cevap: uretimLotuBirlesmeCevabi,
    isle: ({ db, sorgu }) => s.birlesmeOnizleme(db, sorgu.idler) }),
  uc({ yontem: 'POST', tekrarKorumali: true, kilitlenmedeYinele: true, yol: '/stok/uretim-lotlari/birlestir', yetki: 'stok.transfer',
    govde: uretimLotuBirlestirGovdesi, cevap: uretimLotuBirlestirCevabi, isle: ({ db, kullanici, govde }) => s.elleBirlestir(db, kullanici.id, govde.lotIdler) }),
  // 4620 D7d3: sahipsiz lot listesi ve lotu yeni emre bağlama (depo işlemi, bölme ve birleştirmeyle aynı yetki).
  uc({ yontem: 'GET', yol: '/stok/uretim-lotlari/sahipsiz', yetki: OKUMA, sorgu: sahipsizUretimLotlariSorgusu, cevap: sahipsizUretimLotlariCevabi,
    isle: ({ db, sorgu }) => s.sahipsizUretimLotlari(db, sorgu.malzemeId ?? null) }),
  uc({ yontem: 'POST', tekrarKorumali: true, kilitlenmedeYinele: true, yol: '/stok/uretim-lotlari/:id/emre-bagla', yetki: { biri: ['stok.transfer', 'stok.artan-ver'] }, parametre: kimlikParametresi,
    govde: uretimLotuEmreBaglaGovdesi, cevap: uretimLotuEmreBaglaCevabi, isle: ({ db, kullanici, parametre, govde }) => s.lotuEmreBagla(db, kullanici.id, parametre.id, govde.uretimEmriId, islemVarMi(kullanici, 'stok.artan-ver')) }),
  // 4620 D8: lot kartının yeniden basımı (Etiketler penceresi); kart aynı lotun, iz denetim kaydında.
  uc({ yontem: 'POST', tekrarKorumali: true, yol: '/stok/uretim-lotlari/:id/yeniden-bas', yetki: 'stok.istek', parametre: kimlikParametresi,
    govde: uretimLotuYenidenBasGovdesi, cevap: refakatPartisiKartiCevabi, isle: ({ db, parametre }) => s.lotKartiYenidenBas(db, parametre.id) }),
  uc({ yontem: 'GET', yol: '/stok/uretim-lotlari/:id/soy', yetki: OKUMA, parametre: kimlikParametresi, cevap: uretimLotuSoyuCevabi, isle: ({ db, parametre }) => s.uretimLotuSoyu(db, parametre.id) }),
  uc({ yontem: 'GET', yol: '/stok/lot-bekleyen-kartlar', yetki: OKUMA, cevap: lotBekleyenKartlarCevabi, isle: ({ db }) => s.lotBekleyenKartlar(db) }),
  uc({ yontem: 'POST', yol: '/stok/refakat-partileri/:id/iptal-et', yetki: 'stok.transfer', parametre: kimlikParametresi, govde: surumGovdesi, cevap: refakatPartisiCevabi, isle: ({ db, kullanici, parametre, govde }) => s.refakatPartisiIptal(db, kullanici.id, parametre.id, govde) }),
  // 3175 a: emrin fişleri ve bütün hareketleri; stoğu okuyan görür (emri görmek tek başına yetmez), fiyat yok.
  uc({ yontem: 'GET', yol: '/stok/uretim-emirleri/:id/fisler', yetki: OKUMA, parametre: kimlikParametresi, cevap: emirFisleriCevabi, isle: ({ db, parametre }) => emrinFisleri(db, parametre.id) }),
  uc({ yontem: 'GET', yol: '/stok/uretim-emirleri/:id/refakat-partileri', yetki: OKUMA, parametre: kimlikParametresi, cevap: refakatPartileriCevabi, isle: ({ db, parametre }) => s.emrinRefakatPartileri(db, parametre.id) }),
  uc({ yontem: 'POST', tekrarKorumali: true, kilitlenmedeYinele: true, yol: '/stok/sepet/stoktan-dus', yetki: 'stok.cikis', govde: stoktanDusGovdesi, cevap: fisCevabi, isle: ({ db, kullanici, govde }) => { s.eksiOnayiDenetle(kullanici, govde); return s.stoktanDus(db, kullanici.id, govde); } }),
  uc({ yontem: 'GET', yol: '/stok/fisler', yetki: OKUMA, sorgu: fislerSorgusu, cevap: fislerCevabi, isle: ({ db, sorgu }) => s.fisListesi(db, sorgu) }),
  // Malzeme fişleri (kart #492): stok okuyan görür; Logo'ya elle gönderim ve yeniden gönderim ayrı işlemdir (295 a).
  uc({ yontem: 'GET', yol: '/stok/malzeme-fisleri', yetki: OKUMA, sorgu: malzemeFisleriSorgusu, cevap: malzemeFisleriCevabi, isle: ({ db, sorgu }) => mf.malzemeFisiListesi(db, sorgu) }),
  uc({ yontem: 'GET', yol: '/stok/malzeme-fisleri/:id', yetki: OKUMA, parametre: kimlikParametresi, cevap: malzemeFisiAyrintiCevabi, isle: ({ db, parametre }) => s.malzemeFisiAyrintisiOku(db, parametre.id) }),
  uc({ yontem: 'POST', yol: '/stok/malzeme-fisleri/:id/gonder', yetki: 'stok.malzeme-fisi-gonder', parametre: kimlikParametresi, govde: malzemeFisiGonderGovdesi, cevap: malzemeFisiOzeti,
    isle: ({ db, kullanici, parametre, govde }) => mf.malzemeFisiGonder(db, kullanici.id, parametre.id, govde) }),
  // 4760 D4: devreye alma fişi yalnız kişi gönderince Logo'ya gider; satırını devreye alan gibi yalnız yönetici düzeltir (sunucu rolü ayrıca denetler).
  uc({ yontem: 'POST', tekrarKorumali: true, yol: '/stok/devreye-fisleri/:id/gonder', yetki: 'stok.malzeme-fisi-gonder', parametre: kimlikParametresi, govde: surumGovdesi, cevap: devreyeFisi,
    isle: ({ db, kullanici, parametre, govde }) => devreyeFisiGonder(db, kullanici.id, parametre.id, govde) }),
  uc({ yontem: 'POST', tekrarKorumali: true, yol: '/stok/devreye-fisleri/:id/vazgec', yetki: 'stok.malzeme-fisi-gonder', parametre: kimlikParametresi, govde: surumGovdesi, cevap: devreyeFisi,
    isle: ({ db, parametre, govde }) => devreyeFisindenVazgec(db, parametre.id, govde) }),
  uc({ yontem: 'GET', yol: '/stok/devreye-hareketleri/:id', yetki: 'ayarlar.yaz', parametre: kimlikParametresi, sorgu: devreyeHareketiSorgusu, cevap: devreyeHareketiCevabi,
    isle: ({ db, kullanici, parametre, sorgu }) => s.devreyeHareketi(db, kullanici.id, parametre.id, sorgu.malzemeId ?? null) }),
  uc({ yontem: 'POST', tekrarKorumali: true, kilitlenmedeYinele: true, yol: '/stok/devreye-hareketleri/:id/duzelt', yetki: 'ayarlar.yaz', parametre: kimlikParametresi, govde: devreyeDuzeltGovdesi,
    cevap: devreyeDuzeltCevabi, isle: ({ db, kullanici, parametre, govde }) => s.devreyeHareketiDuzelt(db, kullanici.id, parametre.id, govde) }),
  uc({ yontem: 'GET', yol: '/stok/fisler/:id', yetki: OKUMA, parametre: kimlikParametresi, cevap: fisAyrintiCevabi, isle: ({ db, parametre }) => s.fisAyrintisi(db, parametre.id) }),

  // Toplama: liste açılınca en eski girişten gözlere ayrılır ve rotaya dizilir; her adım toplanınca çıkış yazılır.
  uc({ yontem: 'GET', yol: '/stok/toplamalar', yetki: OKUMA, sorgu: toplamalarSorgusu, cevap: toplamalarCevabi, isle: ({ db, kullanici, sorgu }) => s.toplamaListesi(db, kullanici, sorgu) }),
  uc({ yontem: 'GET', yol: '/stok/toplamalar/:id', yetki: OKUMA, parametre: kimlikParametresi, cevap: toplamaAyrintiCevabi, isle: ({ db, kullanici, parametre }) => s.toplamaAyrintisiGor(db, kullanici, parametre.id) }),
  uc({ yontem: 'POST', tekrarKorumali: true, kilitlenmedeYinele: true, yol: '/stok/toplamalar', yetki: 'stok.toplama', govde: toplamaAcGovdesi, cevap: toplamaAyrintiCevabi, isle: ({ db, kullanici, govde }) => s.toplamaAc(db, kullanici, govde) }),
  uc({ yontem: 'POST', tekrarKorumali: true, kilitlenmedeYinele: true, yol: '/stok/toplamalar/:id/adimlar/:adimId/topla', yetki: 'stok.toplama', parametre: toplamaAdimParametresi, govde: adimToplaGovdesi, cevap: toplamaAyrintiCevabi, isle: ({ db, kullanici, parametre, govde }) => { s.eksiOnayiDenetle(kullanici, govde); return s.adimTopla(db, kullanici, parametre.id, parametre.adimId, govde); } }),
  uc({ yontem: 'POST', tekrarKorumali: true, kilitlenmedeYinele: true, yol: '/stok/toplamalar/:id/kapat', yetki: 'stok.toplama', parametre: kimlikParametresi, govde: toplamaKapatGovdesi, cevap: toplamaAyrintiCevabi, isle: ({ db, kullanici, parametre, govde }) => s.toplamaKapat(db, kullanici, parametre.id, govde) }),
  // Malzeme isteği: üretim (Arkon) stok/disari ile açar; depo hazırlar, teslim eder ya da iptal eder.
  uc({ yontem: 'GET', yol: '/stok/malzeme-istekleri', yetki: OKUMA, sorgu: malzemeIstekleriSorgusu, cevap: malzemeIstekleriCevabi, isle: async ({ db, kullanici, sorgu }) => { const l = await s.malzemeIstekleriListesi(db, kullanici, sorgu); return { ...l, satirlar: await s.isteklereTakipEkle(db, kullanici, l.satirlar) }; } }),
  uc({ yontem: 'GET', yol: '/stok/malzeme-istekleri/:id', yetki: OKUMA, parametre: kimlikParametresi, cevap: malzemeIstegiCevabi, isle: ({ db, kullanici, parametre }) => s.malzemeIstegiGor(db, kullanici, parametre.id) }),
  // 4638 D3: depo emir satırından "Malzeme hazırla" (istek aç + hazırla tek işlemde); stok.istek servis içinde ayrıca denetlenir.
  uc({ yontem: 'POST', tekrarKorumali: true, kilitlenmedeYinele: true, yol: '/stok/uretim-emirleri/:id/malzeme-hazirla', yetki: 'stok.transfer', parametre: kimlikParametresi, govde: emirMalzemeHazirlaGovdesi, cevap: emirMalzemeHazirlaCevabi,
    isle: ({ db, kullanici, parametre, govde }) => emirMalzemesiHazirla(db, kullanici, parametre.id, govde) }),
  uc({ yontem: 'POST', yol: '/stok/malzeme-istekleri/:id/hazirla', yetki: 'stok.transfer', parametre: kimlikParametresi, govde: surumGovdesi, cevap: malzemeIstegiCevabi, isle: ({ db, kullanici, parametre, govde }) => s.malzemeIstegiGecir(db, kullanici, parametre.id, 'hazirla', govde) }),
  uc({ yontem: 'POST', kilitlenmedeYinele: true, yol: '/stok/malzeme-istekleri/:id/teslim-et', yetki: 'stok.transfer', parametre: kimlikParametresi, govde: istekTeslimGovdesi, cevap: malzemeIstegiCevabi, isle: ({ db, kullanici, parametre, govde }) => s.istekTeslimEt(db, kullanici, parametre.id, govde) }),
  uc({ yontem: 'POST', yol: '/stok/malzeme-istekleri/:id/iptal-et', yetki: 'stok.transfer', parametre: kimlikParametresi, govde: surumGovdesi, cevap: malzemeIstegiCevabi, isle: ({ db, kullanici, parametre, govde }) => s.malzemeIstegiGecir(db, kullanici, parametre.id, 'iptal', govde) }),
  // Malzeme · Teslim (kart #1208): bütün sayfaların üst çubuğundan; okuma yalnız kişinin kendi kutusu ve istek seçicisidir.
  uc({ yontem: 'GET', yol: '/stok/teslim-kutusu', yetki: 'stok.istek', cevap: teslimKutusuCevabi, isle: async ({ db, kullanici }) => s.kutuyaTakipEkle(db, kullanici, await s.teslimKutusu(db, kullanici)) }),
  uc({ yontem: 'GET', yol: '/stok/teslim-kutusu/takip', yetki: 'stok.istek', cevap: malzemeTakibiCevabi, isle: ({ db, kullanici }) => s.malzemeTakibi(db, kullanici) }),
  // 3085: Okut panelinin "Son yaptıklarım"ı; yalnız kişinin kendi bugünkü teslim ve taşımaları.
  uc({ yontem: 'GET', yol: '/stok/teslim-kutusu/son-islemlerim', yetki: 'stok.istek', cevap: sonIslemlerimCevabi, isle: ({ db, kullanici }) => s.sonIslemlerim(db, kullanici) }),
  uc({ yontem: 'GET', yol: '/stok/teslim-kutusu/sayac', yetki: 'stok.istek', cevap: z.object({ gelen: z.number().int() }), isle: async ({ db, kullanici }) => ({ gelen: await s.gelenTeslimSayisi(db, kullanici) }) }),
  uc({ yontem: 'GET', yol: '/stok/teslim-kutusu/yerdeki-stok', yetki: 'stok.istek', sorgu: yerdekiStokSorgusu, cevap: yerdekiStokCevabi, isle: ({ db, kullanici, sorgu }) => s.yerdekiStok(db, kullanici, sorgu.istasyonId !== undefined ? { istasyonId: sorgu.istasyonId } : { konumId: sorgu.konumId! }) }),
  uc({ yontem: 'GET', yol: '/stok/teslimler/baslatma-karti', yetki: 'stok.istek', sorgu: baslatmaKartiSorgusu, cevap: baslatmaKartiCevabi, isle: ({ db, kullanici, sorgu }) => s.teslimBaslatmaKarti(db, kullanici, sorgu) }),
  uc({ yontem: 'GET', yol: '/stok/teslim-kutusu/kod-coz', yetki: 'stok.istek', sorgu: kodCozSorgusu, cevap: okutCozCevabi, isle: ({ db, kullanici, sorgu, gunluk }) => s.okutCozFasonuyla(db, kullanici, sorgu.kod, gunluk) }),
  // Kişiye teslim (299 b): Teslim al'da gösterilen, imzalı ve kısa süreli kişi kodu; teslim eden okutur.
  uc({ yontem: 'GET', yol: '/stok/teslim-kutusu/kisi-kodu', yetki: 'stok.istek', cevap: kisiKoduCevabi, isle: ({ kullanici }) => s.kisiKodu(kullanici) }),
  uc({ yontem: 'GET', yol: '/stok/teslim-kutusu/sepet', yetki: 'stok.istek', sorgu: istasyonSepetiSorgusu, cevap: istasyonSepetiCevabi, isle: async ({ db, kullanici, sorgu }) => {
    const c = await s.istasyonSepeti(db, kullanici, sorgu.istasyonId);
    return { ...c, satirlar: await s.sepeteBirakmaYaz(db, kullanici, sorgu.istasyonId, c.satirlar) };
  } }),
  uc({ yontem: 'GET', yol: '/stok/teslim-kutusu/is-malzemeleri', yetki: 'stok.istek', sorgu: istasyonSepetiSorgusu, cevap: isMalzemeleriCevabi, isle: ({ db, kullanici, sorgu }) => s.isMalzemeleri(db, kullanici, sorgu.istasyonId) }),
  uc({ yontem: 'POST', kilitlenmedeYinele: true, tekrarKorumali: true, yol: '/stok/teslim-kutusu/is-malzemeleri/iste', yetki: 'stok.istek', govde: isMalzemesiIsteGovdesi, cevap: isMalzemeleriCevabi, isle: ({ db, kullanici, govde }) => s.isMalzemesiIste(db, kullanici, govde) }),
  // Teslim edilmeyen parçayı kullanacak istasyon görür ve "Teslim al" ile çeker (kart #1289); teslim almayla aynı işlem.
  uc({ yontem: 'GET', yol: '/stok/teslim-kutusu/sepet/gelecek', yetki: 'stok.istek', sorgu: istasyonSepetiSorgusu, cevap: gelecekSepetCevabi, isle: ({ db, kullanici, sorgu }) => s.bekleyenSepet(db, kullanici, sorgu.istasyonId) }),
  // Terminalin iki sepeti (745): gelen ve çıkan, seçili emir için tek okuma.
  uc({ yontem: 'GET', yol: '/stok/teslim-kutusu/istasyon-sepetleri', yetki: 'stok.istek', sorgu: istasyonSepetleriSorgusu, cevap: istasyonSepetleriCevabi, isle: async ({ db, kullanici, sorgu }) => {
    const c = await s.istasyonSepetleri(db, kullanici, sorgu.istasyonId, sorgu.uretimEmriId);
    return { ...c, cikan: await s.sepeteBirakmaYaz(db, kullanici, sorgu.istasyonId, c.cikan) };
  } }),
  uc({ yontem: 'GET', yol: '/stok/teslim-kutusu/istasyon-etiketleri', yetki: 'stok.istek', sorgu: istasyonSepetleriSorgusu, cevap: istasyonEtiketleriCevabi, isle: ({ db, kullanici, sorgu }) => s.istasyonEtiketleri(db, kullanici, sorgu.istasyonId, sorgu.uretimEmriId) }),
  uc({ yontem: 'POST', tekrarKorumali: true, kilitlenmedeYinele: true, yol: '/stok/teslim-kutusu/sepet/cek', yetki: 'stok.istek', govde: sepettenCekGovdesi, cevap: teslimCevabi, isle: ({ db, kullanici, govde }) => s.sepettenCek(db, kullanici, govde) }),
  // Terminal başlatmadan önce (kart #1289): eksik girdiye istasyon isteği açar; yetki üretim terminalininkidir. Tekrar korumasız: istek
  // adım ve malzemeyle tekildir, yinelenen çağrı ikinci istek açmaz.
  uc({ yontem: 'POST', kilitlenmedeYinele: true, yol: '/stok/uretim-hazirligi', yetki: 'terminal.uret', govde: uretimHazirligiGovdesi, cevap: uretimHazirligiCevabi, isle: ({ db, kullanici, govde }) => s.uretimHazirligi(db, kullanici, govde) }),
  uc({ yontem: 'GET', yol: '/stok/istek-malzemeleri', yetki: 'stok.istek', sorgu: istekMalzemeSorgusu, cevap: istekMalzemeleriCevabi, isle: ({ db, sorgu }) => s.istekMalzemeleri(db, sorgu.ara) }),
  uc({ yontem: 'POST', tekrarKorumali: true, kilitlenmedeYinele: true, yol: '/stok/malzeme-istekleri/ac', yetki: 'stok.istek', govde: istekAcGovdesi, cevap: malzemeIstegiCevabi, isle: ({ db, kullanici, govde }) => s.genelIstekAc(db, kullanici, govde) }),
  // 4570: teslimsiz üretim etiketi kaydı; basmak Etiket Merkezi'nin ucundandır (etiket-merkezi.bas). Kayıt açmak teslim göndermenin işlemidir.
  uc({ yontem: 'POST', tekrarKorumali: true, kilitlenmedeYinele: true, yol: '/stok/uretim-etiketleri', yetki: 'stok.istek', govde: uretimEtiketiGovdesi, cevap: uretimEtiketiCevabi, isle: ({ db, kullanici, govde }) => s.uretimEtiketiBas(db, kullanici, govde) }),
  uc({ yontem: 'POST', tekrarKorumali: true, kilitlenmedeYinele: true, yol: '/stok/teslimler/gonder', yetki: 'stok.istek', govde: teslimGonderGovdesi, cevap: teslimCevabi, isle: async ({ db, kullanici, govde }) => { await s.gonderimdeGoturuleniSor(db, govde); return s.elleGonder(db, kullanici, govde); } }),
  // 5031: fasona gidecek parça sevkiyat alanına. Depo ve operatör aynı komutla taşır; istasyon kapsamı ve depo yetkisi teslim göndermeninkidir.
  uc({ yontem: 'GET', yol: '/stok/fason-adimlari/:id/tasima', yetki: 'stok.istek', parametre: kimlikParametresi, cevap: fasonTasimaCevabi, isle: ({ db, kullanici, parametre }) => s.fasonTasimaOku(db, kullanici, parametre.id) }),
  uc({ yontem: 'POST', tekrarKorumali: true, kilitlenmedeYinele: true, yol: '/stok/fason-adimlari/:id/alana-tasi', yetki: 'stok.istek', parametre: kimlikParametresi, govde: fasonTasiGovdesi, cevap: fasonTasiCevabi, isle: ({ db, kullanici, parametre, govde }) => s.fasonuAlanaTasi(db, kullanici, parametre.id, govde) }),
  // 5415: bırakılan parça depo teslim alana kadar operatörün sorumluluğundadır; kendisi ya da istasyonun başka operatörü geri çekebilir.
  uc({ yontem: 'POST', tekrarKorumali: true, kilitlenmedeYinele: true, yol: '/stok/fason-adimlari/:id/birak', yetki: 'stok.istek', parametre: kimlikParametresi, govde: fasonBirakGovdesi, cevap: fasonTasiCevabi, isle: ({ db, kullanici, parametre, govde }) => s.fasonuBirak(db, kullanici, parametre.id, govde) }),
  uc({ yontem: 'POST', tekrarKorumali: true, kilitlenmedeYinele: true, yol: '/stok/fason-devirleri/:id/geri-cek', yetki: 'stok.istek', parametre: kimlikParametresi, govde: fasonGeriCekGovdesi, cevap: fasonGeriCekCevabi, isle: ({ db, kullanici, parametre, govde }) => s.fasonuGeriCek(db, kullanici, parametre.id, govde) }),
  uc({ yontem: 'POST', tekrarKorumali: true, kilitlenmedeYinele: true, yol: '/stok/fason-devirleri/:id/teslim-al', yetki: 'stok.transfer', parametre: kimlikParametresi, govde: fasonTeslimAlGovdesi, cevap: fasonTasiCevabi, isle: ({ db, kullanici, parametre, govde }) => s.fasonuTeslimAl(db, kullanici, parametre.id, govde) }),
  // 3187 a: teslim penceresi. Okuma çıkış önerisiyle aynı yetkidedir (yeni veri açmaz); gönderim tek lotlu gönderimle aynı yetki ve denetimlerdedir.
  uc({ yontem: 'GET', yol: '/stok/malzemeler/:id/teslim-lotlari', yetki: OKUMA, parametre: kimlikParametresi, sorgu: teslimLotlariSorgusu, cevap: teslimLotlariCevabi, isle: ({ db, parametre, sorgu }) => s.teslimLotlariOku(db, parametre.id, sorgu.miktar, sorgu.sira, sorgu.uretimEmriId) }),
  uc({ yontem: 'POST', tekrarKorumali: true, kilitlenmedeYinele: true, yol: '/stok/malzeme-istekleri/:id/lotlarla-gonder', yetki: 'stok.istek', parametre: kimlikParametresi, govde: istegeLotlarlaGonderGovdesi, cevap: teslimCevabi, isle: ({ db, kullanici, parametre, govde }) => s.istegeLotlarlaGonder(db, kullanici, parametre.id, govde) }),
  uc({ yontem: 'POST', tekrarKorumali: true, kilitlenmedeYinele: true, yol: '/stok/teslimler/:id/teslim-al', yetki: 'stok.istek', parametre: kimlikParametresi, govde: teslimAlGovdesi, cevap: teslimCevabi, isle: ({ db, kullanici, parametre, govde }) => s.teslimAl(db, kullanici, parametre.id, govde) }),
  // 5349: hatalı parça kaliteye teslimle gider; alan taraf onu teslim-al ile alır. Kararı bu uçlar vermez.
  uc({ yontem: 'GET', yol: '/stok/hatali-parcalar/teslim-bekleyenler', yetki: 'stok.istek', sorgu: teslimBekleyenHatalilarSorgusu, cevap: teslimBekleyenHatalilarCevabi, isle: ({ db, kullanici, sorgu }) => s.istasyonunTeslimsizHatalilari(db, kullanici, sorgu.istasyonId, sorgu.hepsi === '1') }),
  uc({ yontem: 'GET', yol: '/stok/hatali-parcalar/karantina-alanlari', yetki: 'stok.istek', cevap: karantinaAlanlariCevabi, isle: ({ db, kullanici }) => s.karantinaAlanlari(db, kullanici) }),
  uc({ yontem: 'POST', tekrarKorumali: true, kilitlenmedeYinele: true, yol: '/stok/hatali-parcalar/:kayitId/kaliteye-teslim', yetki: 'stok.istek', parametre: hataliTeslimParametresi, govde: hataliTeslimGovdesi, cevap: hataliTeslimCevabi, isle: ({ db, kullanici, parametre, govde }) => s.kaliteyeTeslimEt(db, kullanici, parametre.kayitId, govde) }),
  uc({ yontem: 'POST', tekrarKorumali: true, kilitlenmedeYinele: true, yol: '/stok/hatali-parcalar/:kayitId/payini-ayir', yetki: 'stok.istek', parametre: hataliTeslimParametresi, cevap: hataliTeslimCevabi, isle: ({ db, kullanici, parametre }) => s.hataliPayiniAyir(db, kullanici, parametre.kayitId) }),
  uc({ yontem: 'POST', tekrarKorumali: true, kilitlenmedeYinele: true, yol: '/stok/hatali-parcalar/:kayitId/reworke-gonder', yetki: 'stok.istek', parametre: hataliTeslimParametresi, cevap: hataliGonderCevabi, isle: ({ db, kullanici, parametre }) => s.reworkeGonder(db, kullanici, parametre.kayitId) }),
  uc({ yontem: 'POST', kilitlenmedeYinele: true, tekrarKorumali: true, yol: '/stok/teslimler/:id/reddet', yetki: 'stok.istek', parametre: kimlikParametresi, govde: teslimReddetGovdesi, cevap: teslimCevabi, isle: ({ db, kullanici, parametre, govde }) => s.teslimReddet(db, kullanici, parametre.id, govde) }),
  // Soru 96: istasyondan istek (A) ve okutarak alma (B). Kapsam ve iki imza kuralları servis içindedir.
  uc({ yontem: 'GET', yol: '/stok/teslim-kutusu/malzeme-yerleri', yetki: 'stok.istek', sorgu: malzemeYerleriSorgusu, cevap: malzemeYerleriCevabi, isle: async ({ db, kullanici, sorgu }) => ({ ...await s.malzemeYerleri(db, sorgu.malzemeId), ...await s.malzemeninIstekleri(db, kullanici, sorgu.malzemeId) }) }),
  uc({ yontem: 'POST', kilitlenmedeYinele: true, yol: '/stok/malzeme-istekleri/:id/kabul-et', yetki: 'stok.istek', parametre: kimlikParametresi, govde: istekKabulGovdesi, cevap: malzemeIstegiCevabi, isle: ({ db, kullanici, parametre, govde }) => s.istekKabulEt(db, kullanici, parametre.id, govde) }),
  uc({ yontem: 'POST', yol: '/stok/malzeme-istekleri/:id/reddet', yetki: 'stok.istek', parametre: kimlikParametresi, govde: istekReddetGovdesi, cevap: malzemeIstegiCevabi, isle: ({ db, kullanici, parametre, govde }) => s.istekReddet(db, kullanici, parametre.id, govde) }),
  uc({ yontem: 'GET', yol: '/stok/teslim-kutusu/okutarak-al', yetki: 'stok.istek', sorgu: okutarakAlSorgusu, cevap: okutarakAlCevabi, isle: ({ db, sorgu }) => s.okutarakAlOnizle(db, sorgu.kod, sorgu.yerKodu) }),
  uc({ yontem: 'POST', tekrarKorumali: true, kilitlenmedeYinele: true, yol: '/stok/teslim-kutusu/okutarak-al', yetki: 'stok.istek', govde: okutarakAlGovdesi, cevap: teslimCevabi, isle: ({ db, kullanici, govde }) => s.okutarakAl(db, kullanici, govde) }),
  uc({ yontem: 'POST', kilitlenmedeYinele: true, yol: '/stok/teslimler/:id/itiraz', yetki: 'stok.istek', parametre: kimlikParametresi, govde: itirazGovdesi, cevap: teslimCevabi, isle: ({ db, kullanici, parametre, govde }) => s.teslimItiraz(db, kullanici, parametre.id, govde) }),
  uc({ yontem: 'POST', kilitlenmedeYinele: true, yol: '/stok/teslimler/:id/iptal-et', yetki: 'stok.istek', parametre: kimlikParametresi, govde: surumGovdesi, cevap: teslimCevabi, isle: ({ db, kullanici, parametre, govde }) => s.teslimIptal(db, kullanici, parametre.id, govde) }),
  uc({ yontem: 'POST', tekrarKorumali: true, kilitlenmedeYinele: true, yol: '/stok/teslimler/:id/geri-al', yetki: 'stok.istek', parametre: kimlikParametresi, govde: surumGovdesi, cevap: teslimCevabi, isle: ({ db, kullanici, parametre, govde }) => s.birakilaniGeriAl(db, kullanici, parametre.id, govde) }),

  // Depo yerleşimi: düzenleyici tek komutla kaydeder (raf tanımı işlemi). Kare adı dama tahtası içindir.
  uc({ yontem: 'GET', yol: '/stok/yerlesim', yetki: OKUMA, cevap: yerlesimCevabi, isle: ({ db }) => s.yerlesimOku(db) }),
  uc({ yontem: 'POST', yol: '/stok/yerlesim/kaydet', yetki: 'stok.harita-yaz', govde: yerlesimKaydetGovdesi, cevap: yerlesimCevabi, isle: ({ db, govde }) => s.yerlesimKaydet(db, govde) }),
  uc({ yontem: 'GET', yol: '/stok/ara', yetki: OKUMA, sorgu: araSorgusu, cevap: araCevabi, isle: ({ db, sorgu }) => s.ara(db, sorgu.q, sorgu.elleHedef === '1') }),
  uc({ yontem: 'GET', yol: '/stok/sayim-bekleyenler', yetki: OKUMA, cevap: sayimBekleyenlerCevabi, isle: ({ db }) => s.sayimBekleyenler(db) }),
  // 3398-2: teklif öncesi satın alma kalemleri stokla; fiyat yok. Satın almayı okuyan da görür.
  uc({ yontem: 'GET', yol: '/stok/kontrol-ihtiyaclari', yetki: { biri: [...KONTROL_OKUMA.biri, 'satin-alma.oku'] }, cevap: ihtiyaclarCevabi, isle: ({ db }) => s.ihtiyaclar(db) }),
  uc({ yontem: 'GET', yol: '/stok/olcu-arama', yetki: KONTROL_OKUMA, sorgu: olcuAramaSorgusu, cevap: olcuAramaCevabi, isle: ({ db, sorgu }) => s.olcuyleAra(db, sorgu) }),
  uc({ yontem: 'GET', yol: '/stok/artik-parcalar', yetki: KONTROL_OKUMA, sorgu: artikParcalarSorgusu, cevap: artikParcalarCevabi, isle: ({ db, sorgu }) => s.artikParcaListesi(db, sorgu) }),
  uc({ yontem: 'POST', tekrarKorumali: true, yol: '/stok/artik-parcalar', yetki: 'stok.cikis', govde: artikParcaGovdesi, cevap: artikParcaCevabi, isle: ({ db, kullanici, govde }) => s.artikParcaKaydet(db, kullanici, govde) }),
  // 3398-2 a: satın alma stoktan karşılar (depoya ayırma isteği, kalem azalır); depo ayırır ve teslim eder; iki taraf da iptal eder.
  uc({ yontem: 'POST', tekrarKorumali: true, yol: '/stok/kontrol-ihtiyaclari/karsila', yetki: 'satin-alma.yaz', govde: stoktanKarsilaGovdesi, cevap: ayirmaCevabi, isle: ({ db, kullanici, govde }) => s.stoktanKarsila(db, kullanici, govde) }),
  uc({ yontem: 'GET', yol: '/stok/ayirma-istekleri', yetki: { biri: [...KONTROL_OKUMA.biri, 'satin-alma.oku'] }, sorgu: ayirmaIstekleriSorgusu, cevap: ayirmaIstekleriCevabi, isle: ({ db, sorgu }) => s.ayirmaIstekleriListesi(db, sorgu) }),
  uc({ yontem: 'POST', tekrarKorumali: true, yol: '/stok/ayirma-istekleri/:id/ilerlet', yetki: 'stok.cikis', parametre: ayirmaParametresi, govde: ayirmaIlerletGovdesi, cevap: ayirmaCevabi, isle: ({ db, kullanici, parametre, govde }) => s.ayirmaIlerlet(db, kullanici, parametre.id, govde) }),
  uc({ yontem: 'POST', tekrarKorumali: true, yol: '/stok/ayirma-istekleri/:id/iptal', yetki: { biri: ['satin-alma.yaz', 'stok.cikis'] }, parametre: ayirmaParametresi, govde: ayirmaIptalGovdesi, cevap: ayirmaCevabi, isle: ({ db, kullanici, parametre, govde }) => s.ayirmaIptal(db, kullanici, parametre.id, govde) }),
  uc({ yontem: 'POST', tekrarKorumali: true, yol: '/stok/artik-parcalar/:id/kapat', yetki: 'stok.cikis', parametre: artikParcaParametresi, govde: artikParcaKapatGovdesi, cevap: artikParcaCevabi, isle: ({ db, kullanici, parametre, govde }) => s.artikParcaKapat(db, kullanici, parametre.id, govde) }),
];
