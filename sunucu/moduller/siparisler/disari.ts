// Başka modüller (üretim emirleri, sevkiyat, portal) sipariş ve teklifi buradan alır ve yazar. Fonksiyonlar çağıranın db'sini
// kullanır, transaction açmaz, yetki denetlemez (denetim çağıran modülün ucundadır; siparisler.oku/yaz/onayla dağılımı uçtakiyle aynı
// tutulmalı). Yazmalar satırı FOR UPDATE ile kilitler, çağıranın işlemi içinde çağrılır. Hata UygulamaHatasi'dır (400, 404, 409, 422).
export { siparisinSatirOzetleri, siparisSatiriOzetleri } from './servis.ts';
export type { SiparisSatiriOzeti } from './servis.ts';
// 5441: siparişlerin ya da projelerin iptal edilmemiş kalemlerindeki malzeme kartları (fiyat, adet ve müşteri taşımaz).
export { kalemMalzemeleri } from './sorgular.ts';
// Emri siparişiyle arama (uretim-emirleri): yetki denetlemez, siparisler.oku'yu çağıran denetler.
export { siparisiUyanSatirlar } from './liste-arama.ts';
// Sipariş: okuma, taslak ekleme ve düzenleme (siparisler.yaz), onay, kapatma ve iptal (siparisler.onayla).
export { durumDegistir, siparisAyrintisi, siparisEkle, siparisGuncelle, siparisListesi } from './servis.ts';
// Siparişe bağlı kayıt açarken (projeler): satır çağıranın işlemi boyunca FOR UPDATE ile kilitli okunur; yoksa 404.
export { siparisKilitliAyrinti } from './servis.ts';
// Takvim (891): termini aralıktaki siparişler; yetki denetlemez, çağıran siparisler.oku'yu denetler.
export { takvimKayitlari } from './servis.ts';
// 3478: onay bekleyen siparişler (kademeli uyarı kaynağı); yetki denetlemez.
export { onayBekleyenSiparisler, siparisAcanlari } from './servis.ts';
// Genel arama kaynağı (1242): çekirdek ad kuralıyla bulur, siparisler.oku olana çağırır.
export { kayitAramaKaynaklari } from './arama.ts';
// Plan stüdyosundan acil sipariş (287 b): yalnız müşteri, termin ve kalemle fiyatsız taslak; yetki çağıranın ucunda.
export { taslakSiparisAc } from './servis.ts';
export type { TaslakSiparisVerisi } from './servis.ts';
export type { DurumKomutu } from './kurallar.ts';
// Onay olayı (286 b): dinleyici onayla aynı işlemde çağrılır; reddi onayı geri alır. Plan kablolama.ts'te bağlanır.
export { siparisDegistiDinle, siparisOnaylandiDinle, siparisRevizeEdildiDinle } from './siparis-olaylari.ts';
// 3272-3 a: onayı geri alınan ve iptal edilen sipariş; dinleyici aynı işlemde çağrılır, reddi işlemi geri alır.
export { siparisIptalEdildiDinle, siparisKapandiDinle, siparisOnayiGeriAlindiDinle } from './siparis-olaylari.ts';
export type { SiparisDurumOlayi, SiparisKapandiOlayi } from './siparis-olaylari.ts';
// İptal reddi (2103 a): bağlı açık emir varsa iptal 409. Emirleri üretim emirleri verir, kablolama.ts kaydeder (ADR 0006).
export { bagliEmirCozucusuKaydet as bagliEmirCozucusu } from './bagli-emirler.ts';
export type { BagliEmir, BagliEmirCozucusu } from './bagli-emirler.ts';
// SIP-19 (3254 a): onayı geri alınmış siparişte emre bağlı kalemler kilitlidir; emirleri üretim emirleri verir, kablolama.ts kaydeder.
export { kalemEmirCozucusuKaydet as kalemEmirCozucusu } from './bagli-emirler.ts';
export { takvimEmirCozucusuKaydet as takvimEmirCozucusu } from './bagli-emirler.ts';
// 4763 S2: eksiği yüzünden henüz sipariş olmamış Logo belgelerini sipariş listesine logo verir (kablolama).
export { bekleyenLogoBelgeleriOkuyucuKaydet, siparisLogoEksigiOkuyucuKaydet, type BekleyenLogoBelgeleriOkuyucu } from './servis.ts';
// 4324 D1: teslim performansının depo çıkışları (sevkiyat, emir satırı ve takvim bağıyla; kablolama.ts).
export { teslimSevkiCozucusuKaydet as teslimSevkiCozucusu, type TeslimSevki } from './teslim-sevkleri.ts';
// 5818: müşteriden dönen parça. Stok iadeyi siparişe bağlar ve haber verir; okuyucular kalanı ve sevk adayını aynı sonuçtan alır.
export { iadeDuzeltildi, iadeGeriGonderildi, iadeKabulEdildi } from './iade/servis.ts';
export { satirIadeleri, yerineGidenKalemler, siparisIadeCozucusuKaydet as siparisIadeCozucusu, type SiparisIadesi } from './iade/okuma.ts';
export { iadeEkli } from './iade/kurallar.ts';
export { iadeYerineCozuculeriKaydet as iadeYerineCozuculeri, YERINE_ADEDI_DEGISTI, YERINE_KARARSIZ, YERINE_URETILMEZ } from './iade/yerine-uretim.ts';
// 4827: sipariş listesinin fazla süzgeci; hesabı sevkiyat verir (kablolama).
export { fazlaliSiparisCozucusu } from './servis.ts';
// 4001-7: RFQ'nun toplantıları toplantı modülünden; kablolama.ts kaydeder.
export { rfqToplantiCozucusuKaydet as rfqToplantiCozucusu } from './rfq-toplantilari.ts';
export type { KalemEmirCozucusu } from './bagli-emirler.ts';
// 3429-1: kapatma kapısının eksikleri (sevk, fatura) siparişin akışından gelir.
export { kapanisEksigiCozucusuKaydet as kapanisEksigiCozucusu } from './bagli-emirler.ts';
// 3429-3 F3: "Satın al" kalemine bağlı açık talepler (iptal reddi) ve satın almanın ön talep kaynağı.
export { bagliTalepCozucusuKaydet as bagliTalepCozucusu } from './bagli-emirler.ts';
export type { BagliTalepCozucusu } from './bagli-emirler.ts';
// SIP-78 (4929): siparişin sevkleri (iptal reddi); sevkEngeli siparişin akışında aynı kuralı ekrana taşır.
export { bagliSevkCozucusuKaydet as bagliSevkCozucusu } from './bagli-emirler.ts';
export type { BagliSevkCozucusu } from './bagli-emirler.ts';
// 4895: onaylı siparişin adedi değişince emirlerin ve sevklerin etkisi; hesabı üretim emirleri ve sevkiyat verir (kablolama).
export { adetEtkisiCozucusuKaydet as adetEtkisiCozucusu, type AdetEtkisiCozucusu } from './siparis-adedi.ts';
export { ayirmaNotu, talepNotu } from './siparis-adedi-kurallar.ts';
export { acikSevkIsleri, sevkEngeli } from './kurallar.ts';
export { satinAlinacakKalemler } from './servis.ts';
export type { SatinAlinacakKalem } from './servis.ts';
// 3429-3 F4: sevkiyatın emirsiz kalem adayları.
export { kalemTakviminiKilitle, sevkEdilecekKalemler, takvimSatirininKalemi } from './servis.ts';
export { uretilecekKalemler } from './servis.ts';
export type { UretilecekKalem } from './servis.ts';
export type { SevkEdilecekKalem } from './servis.ts';
export type { KapanisEksigiCozucusu } from './bagli-emirler.ts';
export type { SiparisOnaylandiDinleyicisi, SiparisOnaylandiOlayi } from './siparis-olaylari.ts';
// Teklif (soru 148): okuma, talep, sürüm, kabul, revizyon ya da red ve siparişe dönüşüm; hepsi siparisler.yaz.
export {
  iskontoOnayla, kabulEt, notluGecis, siparisDonustur, surumVer, teklifAyrintisi, teklifDurumlari, teklifEkle, teklifGuncelle, teklifListesi, terminOnayla,
} from './teklif-servis.ts';
// Teklif termin ve fiyat denemesi (44): motoru Reçete ve Rota verir, kablolama.ts kaydeder (siparişler onu ithal edemez, ADR 0006).
// Planlama atölyesi yer tutan satış taslaklarını kilitli iş olarak buradan okur (49); bu yön döngü yapmaz.
export { satisTaslagiKilitleri, teklifDenemeCozucusuKaydet as teklifDenemeCozucusu } from './teklif-deneme.ts';
export type { SatisTaslagiKilidi, TeklifDenemeCozucusu } from './teklif-deneme.ts';
export type { MotorGirdisi as TeklifDenemeGirdisi, MotorSonucu as TeklifDenemeSonucu } from './kurallar.ts';
// Logo satış işinin kaynağı (H10, soru 238): müşteriye verilen teklif sürümü ve onaylı, tekliften açılmış sipariş. Yetki denetlemez; çağıran Logo işidir.
export {
  logoSiraBasliklari, logoSiraBelgeleri, logoSiralari, logoyaGidecekSatisSiparisleri, logoyaGidecekSatisTeklifleri, logoyaGidecekTeklifDurumlari, teklifDurumuIstegi, teklifDurumuLogoSonucu, teklifProjeBeklemesi, teklifLogoProjeKodu, logoyaGidecekProjeler, yenidenDenenecekProje, logoProjeCevapsizVarMi, logoProjeDurumlari, logoProjesiIstegi, logoProjesiSonucu, siparisProjeBeklemesi, siparisLogoProjeKodu, satisSiparisiLogoSonucu, satisTeklifiLogoSonucu, satisTeklifiLogoyaGonderilmeyecek,
} from './logo-gonderim.ts';
export type { SiparislerLogoSiparisi, SiparislerLogoSonucu, SiparislerLogoTeklifi, SiparislerTeklifDurumu, SiparislerLogoProjesi, LogoProjeAdayi, LogoProjeHedefi } from './logo-gonderim.ts';
// 3360-2 a: Logo'ya elle bağlama ve bağı kaldırma (Logo modülü çağırır; yetki onun ucunda).
export { logoBaglamaSirasi, logoSirasiniGeriAl, logoSiparisTeklifSiralari } from './logo-gonderim.ts';
// 4635: Logo'daki halin CORE'la karşılaştırılması (Logo modülü çağırır; yetki onun ucunda).
export { siparisDurumlari, siparisinLogoSatirBaglari, teklifLogoBeklenenleri } from './logo-gonderim.ts';
// 4174: Logo'da açılmış satış siparişini onaylı ve Logo kaydına bağlı alma (Logo modülü çağırır; yetki onun ucunda).
export { LOGODAN_ALINMIS, logodanSiparisAc, logodanTeklifAc, musteriNoluSiparisler } from './logodan-alma.ts';
// 4763: eksik gelen Logo siparişine numara ayırma, açmadan önce ret nedenleri ve açılmış siparişe tamamlanan satırı ekleme.
export { logodanAlinanSiparis, logodanSatirEkle, type LogoSatirSonucu, type LogoSiparisSatiri } from './logodan-alma.ts';
// 4763 S5: açılmış siparişin Logo'daki değişikliğe, iptale ve silinmeye eşlenmesi; çift sayım şüphesinde var olan siparişe bağlama.
export { logoBagsizSiparisler, logodanAlinanSatirlar, logodanSiparisIptal, logodanTerminDoldur, logoKaydinaBagla } from './logodan-alma.ts';
export { siparisNoAyir, siparisRetleri } from './servis.ts';
export { logoBagsizTeklifler, logodanAlinanTeklifSatirlari, teklifiLogoKaydinaBagla } from './logodan-alma.ts';
export { teklifNoAyir, teklifRetleri } from './teklif-servis.ts';
// 4422 D2 (Logo senkronu, çift sayım koruması): CORE'da bu numaralı sipariş var mı; Logo sırası kimliklerinin siparişlerinin firmaları.
export { logoSiraFirmalari, logoTeklifSiraFirmalari, siparisNoVarMi, teklifNoVarMi } from './sorgular.ts';
// 4515 R1: Logo'dan geçmiş fiş alınırken aynı firmanın açık kaydında aynı kart ve miktar (olası çift sayım).
export { acikSiparisEslesmesi, acikTeklifEslesmesi } from './sorgular.ts';
export type { SiparislerLogoBaglamaSirasi } from './logo-gonderim.ts';
export { malzemeKartiIzleri } from './sorgular.ts';
// 4359: silinemeyen kartın kullanıldığı siparişler ve teklifler (malzemeler kablolamadan okur; yetkiyi malzemeler süzer).
export { malzemeKartiKullanimi } from './kart-kullanimi.ts';
// teklif formunun anteti (kurum bilgisi); satın almanın teklif isteme formu okur.
export { kurumBilgisi as teklifFormuKurumBilgisi } from './teklif-formu.ts';
// 3829 dilim 2b: RFQ belge klasörü (Ortak Dosyalar kablolamada bağlanır).
export { rfqKlasorOzeti } from './rfq-servis.ts';
// 3902 (3904-1): toplantı RFQ'yu yalnız okur; kişinin okuma yetkisi ve Ortak Dosyalar düzeyiyle.
export { rfqToplantiOzeti } from './rfq-servis.ts';
export type { RfqToplantiOzeti } from './rfq-servis.ts';
export { rfqAra, rfqKonuOzeti } from './rfq-servis.ts';
export type { RfqKonuOzeti } from './rfq-servis.ts';
export { rfqDegistiDinle } from './siparis-olaylari.ts';
export type { RfqOlayi } from './siparis-olaylari.ts';
// 4064 (4057 a): toplantı gündemi RFQ maddelerinden; madde toplantıda okunur ve yazılır. rfqMaddeYaz maddenin işlemini kendisi de denetler (403).
export { rfqMaddeleri, rfqMaddeYaz, rfqMaddeYetkisi } from './rfq-maddeleri.ts';
export type { RfqMaddeAnahtari, RfqMaddesi, RfqMaddeYazVerisi } from '#paylasilan/sozlesme/siparisler-rfq-formu.ts';
// 4612 a: teklifin müşteri projesi; karşılıklar kablolamada projelerden gelir. Projeler teklif bağını ve sonucunu buradan okur.
export {
  musteriProjesiOkuyucuKaydet, satisProjesiAciciKaydet, satisProjesiAdYaziciKaydet, satisProjesiOkuyucuKaydet, silinenTeklifArsivleyiciKaydet, siparisProjeBaglayiciKaydet,
} from './teklif-projesi.ts';
export type { SatisProjesiBilgisi } from './teklif-projesi.ts';
export { projeTeklifSonuclari, projeyeBagliSatisBelgesiVarMi } from './teklif-projesi-okuma.ts';

// 4970: Denetim Kaydı'nda kaydın görünen numarası; yetki denetlemez, çağıran uç denetler.
export * as denetimEtiketleri from './denetim-etiketi/sorgular.ts';
