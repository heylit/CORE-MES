using System;
using System.Collections.Generic;

namespace LogoYardimcisi
{
    // Logo Objects nesne türleri (DataObjectType; rehber §1.3).
    public static class Nesne
    {
        public const int Malzeme = 0;
        public const int MalzemeFisi = 1;
        public const int AlinanHizmet = 2;
        public const int SatisSiparisi = 3;
        public const int SatinAlmaSiparisi = 4;
        public const int VerilenHizmet = 85;
        public const int TalepKarsilama = 88;
        public const int TalepFisi = 98;
        public const int SatisTeklifi = 135;
    }

    // Logo'ya yazma yalnız bu arayüzle, Logo Objects (COM) nesneleriyle yapılır; SQL ile yazılmaz (rehber §0 kural 1).
    // Bütün çağrılar tek STA iş parçacığından, sırayla gelir. Oturum açılamazsa LogoBaglanamadi, çağrı sırasında koparsa LogoOturumKoptu atılır.
    // Başarıda null, Logo reddettiyse LogoHatasi döner.
    public interface ILogoYazici
    {
        // ImportFromXmlStr(kök, xml) + Post.
        LogoHatasi XmlEkle(int nesne, string kok, string xml);

        // New() + başlık alanları sırayla + her satır için AppendLine ve alanları + son alanlar + Post. Yeni kaydın numarası INTERNAL_REFERENCE'tan (yoksa 0).
        LogoHatasi AlanlaEkle(int nesne, AlanListesi baslik, List<AlanListesi> satirlar, AlanListesi son, out int yeniRef);

        // Read(ref) + başlık alanları + satır değişiklikleri (satırın INTERNAL_REFERENCE'ıyla eşlenir) + AppendLine ile yeni satırlar + Post.
        // Eşlenemeyen satır varsa Post edilmez, hata döner.
        LogoHatasi Guncelle(int nesne, int kayit, AlanListesi baslik, Dictionary<int, AlanListesi> satirlar, List<AlanListesi> yeniSatirlar);

        // Delete(ref).
        LogoHatasi Sil(int nesne, int kayit);

        // Read(ref) sonrası satırların INTERNAL_REFERENCE'ları, satır sırasıyla. Okunamazsa null.
        List<int> SatirRefleri(int nesne, int kayit);

        // Ölçme (rehber §0 kural 4): Read(ref) + ExportToXmlStr(kök). Okunamazsa null.
        string DisaAktar(int nesne, int kayit, string kok);

        // Read(ref) sonrası alan dökümü (FieldName = Value), satırlar dahil. Okunamazsa null.
        List<string> AlanDokumu(int nesne, int kayit);

        // 3698: oturumu (gerekirse) açar ve Logo Objects sürümünü döner; Logo'ya hiçbir şey yazmaz ve veri nesnesi açmaz.
        // Bekleme süresindeyken yeniden bağlanmayı denemez, LogoBaglanamadi'yi (son hata, kalan süre) atar.
        string OturumDene();
    }

    // 3315: Logo'daki proje kartı (kayıt numarası, kod, ad).
    public sealed class ProjeKaydi
    {
        public int Ref;
        public string Kod;
        public string Ad;
    }

    public sealed class KodAd
    {
        public string Kod;
        public string Ad;
    }

    public sealed class MalzemeKaydi
    {
        public int Ref;
        public string Kod;
        public string Ad;
        public int KartTuru;
        public string OzelKod;
        public string Aciklama2;
        public string Aciklama3;
        public string BirimSeti;
        // ITEMS.ACTIVE 1 (VARSAYIM: 0 kullanımda, 1 kullanım dışı; --olc ile doğrulanır).
        public bool Pasif;
    }

    // Logo stok toplamı: malzeme ve ambar başına eldeki miktar (GNTOTST, VARSAYIM; --olc ile doğrulanır).
    public sealed class StokToplami
    {
        public int MalzemeRef;
        public string MalzemeKodu;
        public int AmbarNo;
        public decimal Miktar;
    }

    // Kartın kullanım izi (3079 a): son malzeme hareketinin tarihi ve açık siparişte geçip geçmediği. Yalnız geçiş sayfasının
    // "Kullanılanlar" süzgeci içindir; tarih yalnız çalışılan dönemin hareketlerinden gelir (VARSAYIM; Sorgular.Dogrulanmadi).
    public sealed class MalzemeKullanimi
    {
        public int MalzemeRef;
        public string MalzemeKodu;
        public DateTime? SonHareket;
        public bool AcikSiparis;
    }

    // Malzeme hareketi (STLINE satırı, kart 2961-D4). Giriş/çıkış IOCODE'dan: 1, 2 giriş; 3, 4 çıkış (VARSAYIM; Sorgular.Dogrulanmadi).
    public sealed class MalzemeHareketi
    {
        public int Ref;
        public DateTime Tarih;
        public int FisTuru;
        public int GirisCikis;
        public string FisNo;
        public decimal Miktar;
        public int AmbarNo;
        public string Birim;
    }

    // Alış faturası satırı (son alış fiyatı, kart 2961-D4). Fiyat yerel para; döviz türü ve döviz fiyatı ayrı (PRCURR, PRPRICE).
    public sealed class AlisFiyati
    {
        public int Ref;
        public DateTime Tarih;
        public string CariKod;
        public string FaturaNo;
        public decimal Miktar;
        public string Birim;
        public decimal Fiyat;
        public int DovizTuru;
        public decimal DovizFiyati;
        // 3384-c: yalnız toplu okumada dolar; malzeme başına okumada kart zaten bellidir.
        public string MalzemeKodu;
    }

    // Cari kart (CLCARD). Alan adları Logo'nun genel adlandırmasından (VARSAYIM; Sorgular.Dogrulanmadi).
    public sealed class CariKaydi
    {
        public int Ref;
        public string Kod;
        public string Ad;
        public int KartTuru;
        public string VergiNo;
        public string TcNo;
        public string VergiDairesi;
        public string Adres1;
        public string Adres2;
        public string Ilce;
        public string Il;
        public string PostaKodu;
        public string Telefon;
        public string EPosta;
        public bool Pasif;
    }

    public sealed class HizmetKaydi
    {
        public int Ref;
        public string Kod;
        public string Ad;
        // SRVCARD.ACTIVE 1 (VARSAYIM: ITEMS.ACTIVE gibi 0 kullanımda, 1 kullanım dışı; Sorgular.Dogrulanmadi).
        public bool Pasif;
    }

    // 3360 a: Logo'da belge araması (başlık ve satır içeriği). Proje dışındaki türler son baslangic gününden eskiyi getirmez.
    public static class BelgeTurleri
    {
        public const string Proje = "project", SatisSiparisi = "salesOrder", SatinAlmaSiparisi = "purchaseOrder", Teklif = "salesOffer", Talep = "demand";
        public static readonly string[] Hepsi = { Proje, SatisSiparisi, SatinAlmaSiparisi, Teklif, Talep };
    }

    public sealed class BelgeBulgusu
    {
        public int Ref;
        public string No, BelgeNo, CariKod, CariAd, ProjeKod, ProjeAd, Aciklama;
        public DateTime? Tarih;
        public decimal? NetToplam;
        public int? DovizTuru;
        public bool Iptal;
        public List<BulunanSatir> Satirlar = new List<BulunanSatir>();
    }

    public sealed class BulunanSatir
    {
        public int Ref;
        public string Kod, Ad, Birim, Aciklama;
        public decimal Miktar;
    }

    public sealed class FisBasligi
    {
        public int Ref;
        public string No;
        public int Durum;
        public bool Iptal;
        public string CariKod;
        public decimal NetToplam;
        public int DovizTuru;
        public decimal Kur;
        // 4636 C: yalnız satış teklifinde dolar (PURCHOFFER.PROJECTREF -> PROJECT.CODE); projesizse null.
        public string Proje;
    }

    public sealed class FisSatiri
    {
        public int Ref;
        public int SatirTuru;
        public string Kod;
        public decimal Miktar;
        public bool Kapali;
        public int TeklifSatirRef;
    }

    public sealed class TeklifSatiri
    {
        public int Ref;
        public int SatirTuru;
        public string Kod;
        public decimal Miktar;
        public decimal Fiyat;
        public decimal Kdv;
        public decimal Iskonto;
        public string Birim;
        public decimal SipariseDonen;
        public int DovizTuru;
        public decimal DovizFiyati;
        public bool Iptal;
    }

    public sealed class TalepSatiri
    {
        public int Ref;
        public int Durum;
        public decimal Miktar;
        public decimal Karsilanan;
    }

    public sealed class Karsilama
    {
        public int Ref;
        public int SiparisSatirRef;
        public int TalepSatirRef;
        public decimal Miktar;
    }

    public sealed class MalKabulSatiri
    {
        public int Ref;
        public int SiparisSatirRef;
        public int SiparisRef;
        public string FisNo;
        public string MalzemeKodu;
        public decimal Miktar;
        public string Birim;
    }

    // Kart 3345 a: alış ve satış irsaliyesi başlığı (STFICHE) ve malzeme satırları (STLINE); yalnız okunur. Türler Sorgular.IrsaliyeTurleri.
    // Değişme zamanı Logo sunucusunun yerel saatidir (CAPIBLOCK_MODIFIEDDATE); yalnız imleç olarak kullanılır.
    // 4154: fatura başlığı (INVOICE). Tutarlar yerel para biriminde; Net = NETTOTAL - TOTALVAT, Brut = NETTOTAL (VARSAYIM; Sorgular.Dogrulanmadi).
    public sealed class FaturaBasligiKaydi
    {
        public int Ref;
        public int Tur;
        public string FaturaNo;
        public DateTime Tarih;
        public string CariKodu;
        public int DovizTuru;
        public decimal Net;
        public decimal Kdv;
        public decimal Brut;
        public bool Iptal;
        public DateTime? Degisme;
    }

    // 4154: cari hesap hareketi (CLFLINE). Borç ve alacak SIGN'dan (0 borç, 1 alacak; VARSAYIM), Modul MODULENR.
    public sealed class CariHareketKaydi
    {
        public int Ref;
        public string CariKodu;
        public DateTime Tarih;
        public int Modul;
        public string BelgeNo;
        public decimal Borc;
        public decimal Alacak;
        public int DovizTuru;
    }

    public sealed class IrsaliyeBasligi
    {
        public int Ref;
        public int Tur;
        public string FisNo;
        public string BelgeNo;
        public DateTime Tarih;
        public bool Iptal;
        public int AmbarNo;
        public string CariKodu;
        public string CariAdi;
        public string FaturaNo;
        public bool EIrsaliye;
        public DateTime? Degisme;
        public List<IrsaliyeSatiri> Satirlar = new List<IrsaliyeSatiri>();
    }

    public sealed class IrsaliyeSatiri
    {
        public int Ref;
        public string MalzemeKodu;
        public string MalzemeAdi;
        public decimal Miktar;
        public string Birim;
        public decimal Fiyat;
        public int DovizTuru;
        public decimal DovizFiyati;
        public int SiparisRef;
        public int SiparisSatirRef;
        public string SiparisNo;
    }

    public sealed class FaturaOzeti
    {
        public int Ref;
        public string No;
        // 3472: INVOICE.TRCODE (1 alış, 6 alış iade ...) ve CANCELLED; iptal fatura da döner, CORE "iptal" diye gösterir.
        public int Tur;
        public bool Iptal;
    }

    // Kart 2987: satın alma siparişinin içeriği (Logo'da CORE MES dışında açılmış siparişi düzeltmek için okuma; D7). Yalnız TRCODE 2.
    // Kolon adları ölçülmedi (Sorgular.Dogrulanmadi): satır fiyatı, döviz fiyatı, KDV, birim, termin ve açıklama ölçümle doğrulanır.
    public sealed class SiparisIcerigi
    {
        public int Ref;
        public string No;
        public DateTime? Tarih;
        public string CariKod;
        public int DovizTuru;
        public decimal Kur;
        public int Durum;
        public bool Iptal;
        public List<SiparisIcerikSatiri> Satirlar = new List<SiparisIcerikSatiri>();
    }

    public sealed class SiparisIcerikSatiri
    {
        public int Ref;
        public int SatirTuru;
        public string Kod;
        public string Ad;
        public decimal Miktar;
        public string Birim;
        // Yerel para birim fiyatı; dövizli siparişte döviz fiyatı ayrı.
        public decimal Fiyat;
        public decimal DovizFiyati;
        public decimal Kdv;
        public DateTime? Termin;
        public string Aciklama;
        public bool Kapali;
    }

    // Fiş numarası Logo'da tekil olmak zorunda değildir: aynı numarada birden çok kayıt varsa hangisinin kastedildiği bilinmez, okuma durur.
    public sealed class BirdenCokKayit : Exception
    {
        public BirdenCokKayit(string no) : base("Logo'da " + no + " numaralı birden çok satın alma siparişi var; Logo'da numarayı tekilleştirin.") { }
    }

    // Logo'dan okuma yalnız bu arayüzle, salt okunur SELECT'lerle yapılır (rehber §0 kural 1; sorgular Sorgular.cs'te).
    // Bulunamayan kayıt 0 ya da null döner.
    public sealed class SatisMusterileri
    {
        public const int Sinir = 20;
        public List<string> Kodlar = new List<string>();
        public int Sayi;
    }

    public interface ILogoOkuma
    {
        int MalzemeRef(string kod);
        MalzemeKaydi Malzeme(string kod);
        // 2114b: kart kayıt numarasıyla, kullanım dışı bilgisiyle; yoksa null. Hizmet kart türüyle (alınan 1, verilen 2) aranır.
        MalzemeKaydi MalzemeRefIle(int kayit);
        HizmetKaydi HizmetRefIle(int kayit, int kartTuru);
        // Logo'daki bütün malzeme kartı kodları; TMI yeni kod verirken bunları atlar (2089-2 a).
        List<string> MalzemeKodlari();
        // Malzeme kartları kayıt sırasıyla, sonGorulen'den sonrası, en çok enCok kart (2116: Logo'dan kart okuması).
        List<MalzemeKaydi> MalzemeKartlari(int sonGorulen, int enCok);
        // Kayıt sırasıyla sonGorulen'den sonraki en çok enCok kartın ambar başına stok toplamı; satırı olmayan kart dönmez.
        List<StokToplami> StokToplamlari(int sonGorulen, int enCok);
        // Kayıt sırasıyla sonGorulen'den sonraki en çok enCok kartın kullanım izi; her kart döner (hareketsiz kartta tarih null).
        List<MalzemeKullanimi> MalzemeKullanimlari(int sonGorulen, int enCok);
        // 3080 a: kullanımdaki malzeme kartları kodda ya da adda (içinde) aranır, kod sırasıyla en çok enCok.
        List<MalzemeKaydi> MalzemeAra(string metin, int enCok);
        // Kullanımdaki cariler kodda, ünvanda (içinde) ya da vergi / T.C. kimlik numarasında (tam) aranır (2118).
        List<CariKaydi> CariAra(string metin, int enCok);
        CariKaydi Cari(string kod);
        List<KodAd> BirimSetleri();
        List<KodAd> Ambarlar();
        List<KodAd> Cariler();
        int CariRef(string kod);
        // 3315: proje kartı koduyla; yoksa null. Tablo adı gerçek Logo'da ölçülmedi (kurulum/logo-yardimcisi.md).
        ProjeKaydi Proje(string kod);
        HizmetKaydi Hizmet(string kod, int kartTuru);
        FisBasligi Siparis(string no, int trcode);
        FisBasligi SiparisRefIle(int kayit, int trcode);
        List<FisSatiri> SiparisSatirlari(int fisRef);
        // Kart 3007: satırın Logo'daki birim kodu (satır ref -> kod; birimi okunamayan satır listede yok). Düzenleme birimi yalnız değiştiyse yazar;
        // birim okunamazsa Logo'da açılmış siparişte (externalOrder) reddeder, CORE siparişinde yazar.
        Dictionary<int, string> SiparisSatirBirimleri(int fisRef);
        List<MalKabulSatiri> MalKabul(int sonGorulen, int enCok);
        List<FaturaOzeti> Faturalar(int siparisRef);
        // Kart 3345 a: irsaliyeler başlık kaydı sırasıyla (sonGorulen'den sonrası, baslangic gününden eski gelmez), değişenler (değişme zamanı,
        // eşitte başlık kaydı sırasıyla) ve baslangic'tan beri var olan başlık kayıtları (silineni bulmak için). Satırlar başlıkla gelir.
        List<IrsaliyeBasligi> Irsaliyeler(int sonGorulen, DateTime baslangic, int enCok);
        List<IrsaliyeBasligi> DegisenIrsaliyeler(DateTime sonra, int sonRef, DateTime baslangic, int enCok);
        List<int> IrsaliyeRefleri(DateTime baslangic);
        // 4154: fatura başlıkları türün TRCODE'larıyla (Sorgular.FaturaTurKodlari), kayıt sırasıyla; donem 0 açık dönem, değilse o dönemin tablosu.
        // Değişenler yalnız açık dönemden, (değişme zamanı, kayıt) sırasıyla, bütün okunan türler. Cari hareketler açık dönemden, iptal olmayanlar.
        List<FaturaBasligiKaydi> FaturaBasliklari(string tur, int sonGorulen, DateTime baslangic, int donem, int enCok);
        List<FaturaBasligiKaydi> DegisenFaturalar(DateTime sonra, int sonRef, DateTime baslangic, int enCok);
        List<CariHareketKaydi> CariHareketleri(int sonGorulen, DateTime baslangic, int enCok);
        FisBasligi Talep(string no);
        List<TalepSatiri> TalepSatirlari(List<int> satirRefleri);
        List<Karsilama> Karsilamalar(int siparisRef);
        Karsilama KarsilamaBul(int talepSatirRef, int siparisSatirRef);
        // Teklifte kullanılan CRM satış müşterisi: bağ sırasındaki ilki (SatisMusterileri ile aynı sıra).
        string SatisMusterisiKodu(string cariKod);
        // 3391: cariye bağlı CRM satış müşterileri, bağ kaydının oluşma sırasıyla; en çok SatisMusterisiSiniri kod ve bütün bağların sayısı.
        SatisMusterileri SatisMusterileri(string cariKod);
        // 4764: en az bir kullanımdaki CRM satış müşterisine bağlı bütün cari kodları, kod sırasıyla (SatisMusterileri ile aynı bağ koşulu).
        List<string> CrmCarileri();
        FisBasligi Teklif(string no);
        FisBasligi TeklifRefIle(int kayit);
        List<TeklifSatiri> TeklifSatirlari(int teklifRef);
        FisBasligi MalzemeFisi(string no, int trcode);
        List<FisSatiri> MalzemeFisiSatirlari(int fisRef);
        // 2961-D4: malzemenin hareketleri kayıt sırasıyla (sonGorulen'den sonrası, en çok enCok) ve en yeni alış faturası satırları.
        List<MalzemeHareketi> MalzemeHareketleri(int malzemeRef, int sonGorulen, int enCok);
        // 3204: en yeniden geriye (once 0 ise sınırsız, değilse once'den küçük kayıtlar), en çok enCok; kart son hareketleri tek istekle gösterir.
        List<MalzemeHareketi> MalzemeHareketleriGeriye(int malzemeRef, int once, int enCok);
        List<AlisFiyati> SonAlisFiyatlari(int malzemeRef, int enCok);
        // 3384-c: bütün kartların alış faturası satırları kayıt sırasıyla (sonGorulen'den sonrası, en çok enCok); CORE son alış kopyasını imleçle doldurur.
        List<AlisFiyati> TopluAlisFiyatlari(int sonGorulen, int enCok);
        // Kart 2987: fiş numarasıyla satın alma siparişi (TRCODE 2) başlığı ve satırları; tür sabittir, çağıran seçemez. Yoksa null;
        // aynı numarada birden çok sipariş varsa BirdenCokKayit.
        SiparisIcerigi SatinAlmaSiparisiIcerigi(string no);
        // 3360 a: türde (BelgeTurleri) başlıkta ya da satırda metni içeren belgeler, en yeni önce, en çok enCok; her belgeyle eşleşen satırları.
        List<BelgeBulgusu> BelgeAra(string tur, string metin, DateTime baslangic, int enCok);
    }
}
