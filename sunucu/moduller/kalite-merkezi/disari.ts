import type { KapanisCozucusu } from '../uretim-emirleri/disari.ts';
import * as servis from './servis.ts';

// Başka modüller (yönetici paneli) kalite özetini buradan alır. Çağıranın db'sini kullanır, yetki denetlemez (denetim çağıran modülün ucundadır).
export { ozet } from './servis.ts';
// 5526: firmadaki kaynağında muayenenin reti (kablolama).
export { firmadaMuayeneReti } from './servis.ts';
// İlk parça kararı (229 a): Arkon numune kararı buradan verir; yetkiyi Arkon'un ucu denetler.
export { ilkParcaKarari } from './servis.ts';
// 4901: bekleyenin ilk parça mı periyodik numune kararını mı beklediğini terminal modülü söyler (kablolama).
export { adimKapilariCozucusuKaydet, type AdimKapilari } from './ilk-parca-olcusu/servis.ts';
export { yenidenIlkParcaCozucusuKaydet } from './belge-kaydi/fai.ts';
// 4877: açık numunenin ilk parça mı periyodik mi olduğunu terminal modülü söyler (kablolama).
export { acikIstekCozucusuKaydet } from './olcum-isleri/servis.ts';
// 5682: adımın terminale gidip gitmediğini ve partilerini terminal modülü söyler (kablolama).
export { adimTerminalCozucusuKaydet, type AdimTerminalHali } from './adim-terminali.ts';
// 5682: emre özel numune planı: değişince terminal ekranı yenilenir; bölünen işte plan kola geçer (kablolama).
export { emirBolunduPlani, emirDagitildiPlani, emirPlaniDegistiKaydet, kolAdimlariPlani } from './emir-plani/servis.ts';
// Arkon'un ilk parça kapısı kararı buradan okur (denetim #12): emir başına son karar; kararsız emir haritada yoktur. Yetki denetlemez.
export { adimIlkParcaKararlari, ilkParcaKararlari } from './servis.ts';
// 3689-2: ilk parça onayının tek kaynağı numune planıdır. Arkon ilk parça kapısını ve sayım kilidini parça ve OP başına buradan okur;
// planı olmayan op haritada yoktur (geçiş kuralı: rotadaki eski seçim). Yetki denetlemez.
export { ilkParcaPlanlari, isEmriIlkParcaPlanlari, type IlkParcaPlani, type IsEmriIlkParcaPlani } from './studyo.ts';
// Askıdaki tedarikçi (karar 87): Satın alma tedarikçinin kalite onayını buradan okur. Uygulamanın tedarikçisinde firma kimliği yoktur; ad
// ve kod döner, firmaya eşleme okuyanındır. Yetkiyi çağıranın ucu denetler.
// Tedarikçi onay durumu (236 a): durumun sahibi Kalite Merkezi'dir. Satın alma firma kimliğiyle okur; kaydı olmayan firma haritada
// yoktur. Firma kimliği olmayan eski kayıt kod ya da adla bağlanır (kurallar.ts). Yetkiyi çağıranın ucu denetler.
export { tedarikciOnayDurumlari } from './servis.ts';
export type { KmTedarikciDurumu } from '#paylasilan/sozlesme/kalite-merkezi.ts';
// 4513: tedarikçi değerlendirme durumu (sekiz durum, teklif ve sipariş seçilebilirliği sözleşmede TD_SECILEBILIRLIK). Değerlendirme kaydı
// gelene kadar durum Kalite kaydının "Onay durumu"ndan okunur (kaynak 'kalite_kaydi'). Durumu olmayan firma haritada yoktur. Yetkiyi
// çağıranın ucu denetler.
export { tedarikciDegerlendirmeDurumlari } from './tedarikci-degerlendirmesi/servis.ts';
export type { TdDurumu, TdFirmaDurumu, TdSecim } from '#paylasilan/sozlesme/kalite-merkezi-tedarikci-degerlendirmesi.ts';
// Kategori başına Kalite kararı (2461-2 a, 2466-2 a): satın alma firma kimlikleriyle okur. İstenen her firma haritadadır; kararı olmayan
// kategori listede yoktur ("Kalite kararı yok"). Firma geneli kayıt Askıda ise firmaAskida doludur ve her karar onaysız, kaynağı
// 'firma_askida' döner. Yetkiyi çağıranın ucu denetler.
export { kategoriOnaylari } from './kategori-onayi/servis.ts';
// Onaylı tedarikçi listesi (3279 a): firma geneli durum, ad ile eşlenme, kritiklik, sertifikalar ve bitişi, son denetim, geçerli kategori
// kararları. Kaydı ya da kararı olan her firma haritadadır. Yetkiyi çağıranın ucu denetler.
export { onayliListe } from './kategori-onayi/servis.ts';
export type { KmOnayliListeSatiri } from '#paylasilan/sozlesme/kalite-merkezi-kategori-onayi.ts';
export type { KmKategoriDurumu, KmKategoriKaynagi, KmKategoriOnayi, KmKategoriTuru } from '#paylasilan/sozlesme/kalite-merkezi-kategori-onayi.ts';
// DÖF (155 a): DÖF'ün tek sahibi Kalite Merkezi'dir. Denetim hazırlığı bulgusundan DÖF'ü buradan açar (aynı kaynak anahtarı ikinci DÖF
// açmaz, var olanı döner) ve kaynak anahtarı başına durumunu buradan okur. Yetkiyi çağıranın ucu denetler; açan kişi kayıtta yazan olur.
export { dofAc, dofDurumlari } from './servis.ts';
// 3478: kademeli uyarı kaynakları; yetki denetlemez.
export { acikDofler, kararBekleyenNcrler } from './servis.ts';
export type { DofAcIstegi, DofDurumu, DofKaynagi } from './kurallar.ts';
// AQL lot planı ve lot kararı (564 2 a, 4 a, 6 a): Arkon kalite istasyonu numune sayısını ve kabul sayısını buradan alır, lot kararını
// buraya lot kabul kaydı olarak yazar. Plan uygulamanın varsayılan AQL ayarından (ya da Hazırlık'ın değiştirdiği ayardan) ve parti
// büyüklüğünden; karar sunucuda hesaplanır. Stok yansıması çağıranındır. Yetkiyi çağıranın ucu denetler.
export { lotKarariYaz, muayenePlaniOner, topluMuayeneOkumasi } from './servis.ts';
// Emir sayfasından verilen lot kararının tabanı: o lotta ölçülüp sınır dışı çıkan parçalar (5682).
export { adimdaOlcumVarMi, kontrolLotuKusurlari } from './emir-kalitesi/servis.ts';
// 4367: opun AQL lot kuralı (numune planı); Arkon terminalin lot planını, Plan opun süresini (numune başına) buradan okur. Yetki denetlemez.
export { aqlKurallari } from './studyo.ts';
// 4367 (D2): plan süresi kalite adımının lot numunesiyle (yalnız AQL lot kuralı olan op); Plan adım adedini verir. Yetki denetlemez.
export { etkinAqlKurallari, numuneAdetleri, type AqlKaynagi, type EtkinAqlKurali, type NumuneAdedi } from './servis.ts';
export type { MuayenePlaniSonucu } from './servis.ts';
export type { AqlSinifi, LotBulunani, LotKarariIstegi, MuayeneAqlAyari, MuayenePlani, NumuneBasamagi } from './kurallar.ts';
// Stüdyo (595 1 b, 597 a, 600 a): teknik resim, balon, numune planı, numune ve ölçümün sahibi Kalite Merkezi'dir. Arkon kalite
// istasyonu ve Hazırlık parçanın resim ve planını buradan okur; numuneyi, ölçümü (kaynak: operatör, kalite, CMM) ve numune kararını
// buraya yazar. Yetkiyi ve emrin kapsamını çağıranın ucu denetler; yazan kişi kayıtta tutulur.
export { acikNumuneler, emirNumuneleri, emirOlcumleri, numuneIste, numuneKarari, numuneOku, olcumYaz, resimDosyasi, studyoParcasi, taslakResimleri } from './studyo.ts';
// 2131-2 a: numune kararı; ret aynı işlemde NCR açar ve NCR'yi döner. Arkon `numuneKarari` yerine bunu çağırır.
export { numuneKarariVer } from './servis.ts';
export type { KmNumune, KmNumuneIstegi, KmNumuneKarari, KmOlcum, KmOlcumKaynagi, KmOlcumVerisi, KmStudyoParcaCevabi } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
// Kapanış maddeleri (1074 a): Üretim Emirleri emrin kapanışında "ölçüm ve numune kararları" ile "açık NCR" maddelerini
// buradan okur (bağı kablolama.ts kurar). Var olmayan emir haritada yoktur (tek emirde null). NCR emre hatalı parça kararının kaynak bağıyla ya da emir
// alanındaki numarayla bağlanır; bağdan önce açılmış hatalı parça NCR'si açıkken madde bilinmiyordur (null). Yetki denetlemez.
export const kapanisNcrDurumlari: KapanisCozucusu = servis.kapanisNcrDurumlari;
export const kapanisOlcumDurumlari: KapanisCozucusu = servis.kapanisOlcumDurumlari;
export const { kapanisNcrDurumu, kapanisOlcumDurumu } = servis;
// Açık NCR'li partiler (1222 a): stok ürün sevkinde ve depo çıkışında verilen partilerden açık NCR'nin lotuna ya da emrine uyanları
// buradan alır ve sevk etmez (bağı kablolama.ts kurar). Salt okur, yetki denetlemez.
export { acikNcrPartileri } from './servis.ts';
// 5385: açık bir uygunsuzluğun ayırdığı ya da kırmızı saydığı parçanın durduğu lotlar; kalkan lot reddi onları serbest bırakmaz (bağı kablolama kurar).
export { acikKaydinKirmizisi } from './servis.ts';
// 5565: bırakmayan kararla kapanmış uygunsuzluğun, lot reddiyle kırmızıyken saydığı parça; lot yeniden kabul edilince de kırmızı kalır (bağı kablolama kurar).
export { kapaliKaydinSaydigi } from './servis.ts';
// Karantina defteri (5383): stok kırmızı parçayı hangi uygunsuzluğun aldığını buradan okur; uygunsuzluk sürerken verilen kararın hareketlerini
// aynı uygunsuzlukla buraya yazar (bağı kablolama kurar). Yetkiyi kararın ucu denetler.
export { karantinaDefterineYaz, karantinaSahipleri } from './servis.ts';
// 5515: lot numarasıyla yazılmış uygunsuzluklar ve bırakan kararın ayırmış olduğu hareketler (bağı kablolama kurar). Yetki denetlemez.
export { lotUygunsuzluklari } from './servis.ts';
// Ctrl K kayıt kaynakları (1238): çekirdeğin genel araması NCR ve karar bekleyen hatalı parçayı buradan bulur (ad kuralıyla, kayıt satırı
// yok). Yetkiyi çekirdek kaynağın `yetki` alanıyla denetler; sonuç kaydı açar, yazma ekrandadır.
export { kayitAramaKaynaklari } from './servis.ts';
export { malzemeKartiIzleri } from './sorgular.ts';
// 4248 G3: Üretim akışının Kalite satırları (ilk parça kararı, numune isteği ve kararı); emir ve adım kimlikle. Yetkiyi çağıranın ucu denetler.
export { uretimAkisiKaliteKayitlari, type KaliteAkisSatiri, type KaliteAkisTuru } from './uretim-akisi/sorgular.ts';
// 5425: uygunsuzluğun açılışı, kararı ve kapanışı; emre bağı yoksa emirId null. Yetkiyi çağıranın ucu denetler.
export { uretimAkisiUygunsuzluklari, type UygunsuzlukAkisSatiri } from './uretim-akisi/oku.ts';
// 3148: mal kabul satırlarının GKK özeti (GKK no, zaman, kabul/hatalı miktar, karar, NCR no, not); GKK'sız satır haritada yok. Yetki denetlemez.
export { girisDurumlari, girisOzetleri } from './servis.ts';
// 5579: tedarikçi karnesinin hatalı parça oranı; kablolama bağlar.
export { girisLotAdetleri } from './servis.ts';
// 4892: müşteri iadesinin kabulü uygunsuzluğu açar, düzeltmesi kapatır; stok çağırır (bağ kablolamada), aynı işlemde.
export { iadeKarariBekleyenPartiler } from './servis.ts';
// 5488: elle geri alınan çıkışla dönen malzeme lotunun açık uygunsuzluğuna katılır; stok çağırır (bağ kablolamada), aynı işlemde.
export { geriDoneniAyir } from './geri-donen.ts';
export { acikSikayetler, musteriIadesiYansit, sikayetBaglari } from './iade-sikayeti.ts';
// 5411: değişiklik emrinin stok kararı bağlı uygunsuzluğu buradan açar ve bugünkü etkisini okur (bağ kablolamada). Yetkiyi kararın ucu denetler.
export { degisiklikKarariniIsle, degisiklikStokEtkileri } from './degisiklik-uygunsuzlugu.ts';
export type { GirisOzeti } from './servis.ts';
export { fasonTamamlandiYansit } from './fason-giris.ts';
// 3975-1: PPAP dosyası proses parça dosyasının halkalarını (rota, kontrol planı, ilk parça, bağlama) okur; Proses bu modülü ithal ettiği
// için çözücü kablolamada bağlanır. Yetki denetlemez.
export {
  parcaninOnayliPpapDurumu, parcaninSonPpapDosyasi, ppapDegisiklikCozucusuKaydet, ppapPfmeaCozucusuKaydet, ppapProsesCozucusuKaydet, type PpapDegisiklikCozucusu, type PpapPfmeaCozucusu, type PpapProsesCozucusu,
} from './ppap/servis.ts';
// 3970 a: kontrol planının PFMEA sütununun okuyucusu proses modülündedir; kablolama bağlar (doğrudan ithal döngü olur). Yetki denetlemez.
export { pfmeaKaynagiCozucusuKaydet as pfmeaKaynagiCozucusu } from './studyo.ts';
export type { PfmeaKaynagiCozucusu } from './studyo.ts';
export { kontrolPlaniKapisiKaydet, parcaninKontrolPlaniSurumleri } from './studyo.ts';
// 4205 (APQP otomatik kanıtı): parçanın MSA çalışma sayısı ve son güncellemesi; kontrol planı yayını parcaninKontrolPlaniSurumleri'ndedir.
export { parcaMsaOzeti as msaOzeti } from './msa/sorgular.ts';
export type { KontrolPlaniSurumu } from './studyo.ts';
// 4184-3: Çizim Merkezi kök revizyonunun üstünde kontrol planı balonları (salt okunur katman); kablolamada kaydolur.
export { cizimdekiBalonKatmanlari } from './cizim-katmani.ts';
// 4589 b: Ortak Dosyalar'ın "Yeniden dene"si GKK formunu buradan yeniden ürettirir (kablolama.ts'te bağlanır).
export { gkkOrtakDosyayaYaz } from './gkk-ortak-dosya.ts';
// 4881: denetim eksikleri; tarihi yazılmamış açık DÖF ve karar bekleyen uygunsuzluklar. Yetki denetlemez.
export { tarihsizAcikKayitlar } from './servis.ts';
// 4877: majör ve kritik hatalı parça kararının kurul imzası. Üretim emirleri bekleyeni kablolamayla sorar; emir iptalinde imza görevleri kalkar.
export { emirIptalKurulGorevleri, kurulBeklemeleri, kurulReddi, onayliKurulKarari, reworkUygulandi } from './hatali-kurul/servis.ts';
// 4877 D3c: sınır dışı ölçümü açık adımda sayılan parça ve ilk parça onayıyla açılan sayım; üretim emirleri kablolamayla sorar, bildirir.
export { ilkParcaOnayiniAyir, kaydiActiMi, sayimiTutanAyirma } from './ayirma/servis.ts';
