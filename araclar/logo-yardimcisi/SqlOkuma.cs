using System;
using System.Collections.Generic;
using System.Data;
using System.Data.SqlClient;
using System.Globalization;
using System.Text.RegularExpressions;

namespace LogoYardimcisi
{
    // Bütün SQL metni burada; yalnız SELECT (rehber §0 kural 1: Logo tablolarına SQL ile yazılmaz).
    // Tablo adı kalıbı firma bazlı LG_<firma>_<tablo>, dönem bazlı LG_<firma>_<dönem>_<tablo> (rehber §1.2); firma ve dönem ayardan gelir.
    // Kolon adları rehberin veri sözlüğündendir (§2); sözlükte olmayanlar Sorgular.Dogrulanmadi'da listelenir ve --deneme ile denetlenir.
    public sealed partial class Sorgular
    {
        public readonly string MalzemeRef, Malzeme, MalzemeRefIle, HizmetRefIle, MalzemeKodlari, MalzemeKartlari, StokToplamlari, MalzemeKullanimlari, MalzemeAra, CariAra, Cari, BirimSetleri, Ambarlar, Cariler, CariRef, Proje, Hizmet, Siparis, SiparisRefIle, SiparisSatirlari,
            MalKabul, Faturalar, Talep, TalepSatirlari, Karsilamalar, KarsilamaBul, SatisMusterisi, SatisMusterileri, CrmCarileri, Teklif, TeklifRefIle, TeklifProjeli, TeklifRefIleProjeli, TeklifSatirlari,
            MalzemeFisi, MalzemeFisiSatirlari, IrsaliyeBasliklari, DegisenIrsaliyeler, IrsaliyeRefleriSorgusu, IrsaliyeSatirlari, MalzemeHareketleri, MalzemeHareketleriGeriye, SonAlisFiyatlari, TopluAlisFiyatlari, SiparisIcerikBasligi, SiparisIcerikSatirlari, SiparisSatirBirimleri,
            BelgeAraSatisSiparisi, BelgeAraSatinAlmaSiparisi, BelgeAraTeklif, BelgeAraTalep, BelgeAraProje, BelgeSatirSiparis, BelgeSatirTeklif, BelgeSatirTalep, BelgeAraTalepTursuz, BelgeSatirTalepTursuz,
            FaturaSatis, FaturaAlis, FaturaSatisIade, FaturaAlisIade, DegisenFaturalar, CariHareketleri;

        // Rehberde kolon olarak geçmeyen, Logo'nun genel adlandırmasından alınanlar (VARSAYIM).
        public static readonly string[] Dogrulanmadi =
        {
            "LG_<f>_SRVCARD.CARDTYPE (1 alınan, 2 verilen)", "LG_<f>_<d>_STLINE.IOCODE, LINETYPE, STOCKREF, UOMREF", "LG_<f>_<d>_DEMANDLINE.LOGICALREF ile satır okuma",
            "LG_<f>_PURCHOFFER.CLIENTREF, NETTOTAL, TRCURR, TRRATE, CANCELLED", "LG_<f>_PURCHOFFER.PROJECTREF -> PROJECT.CODE (4636 C; belge aramasında da okunur)", "LG_<f>_<d>_INVOICE.CANCELLED, TRCODE (3472 sipariş faturası)", "LG_<f>_PURCHOFFERLN.CANCELLED, ORDEREDAMOUNT (3469; EkoTigerAPI toOrder aynı kolonları okur)", "LG_<f>_PURCHOFFERLN.STOCKREF, LINETYPE, AMOUNT, PRICE, UOMREF",
            "LG_<f>_ITEMS.ACTIVE (0 kullanımda)", "LG_<f>_<d>_GNTOTST.STOCKREF, INVENNO (-1 bütün ambarların toplamı), ONHAND",
            "LG_<f>_CLCARD.CARDTYPE, TAXNR, TCKNO, TAXOFFICE, ADDR1, ADDR2, TOWN, CITY, POSTCODE, TELNRS1, EMAILADDR",
            "LG_<f>_SRVCARD.ACTIVE (0 kullanımda) ve Logo Objects RECORD_STATUS alanı (malzeme ve hizmet kartı) kart pasife almada",
            "LG_<f>_<d>_STLINE.DATE_, TRCODE (1 alış), IOCODE (1, 2 giriş; 3, 4 çıkış), CANCELLED, SOURCEINDEX, PRICE, PRCURR, PRPRICE, CLIENTREF (2961-D4 okumaları)",
            "LG_<f>_<d>_ORFICHE.DATE_; LG_<f>_<d>_ORFLINE.PRICE, PRPRICE, VAT, UOMREF, DUEDATE, LINEEXP; LG_<f>_SRVCARD.DEFINITION_ satır adı (2987 sipariş içeriği; ölçüm bekliyor, kart 2980 b)",
            "LG_<f>_<d>_ORFLINE.UOMREF -> LG_<f>_UNITSETL.CODE satır birimi (3007: düzenleme birimi yalnız değiştiyse yazar; ölçüm bekliyor, kart 2980 b)",
            "LG_<f>_<d>_STLINE.DATE_ son hareket yalnız çalışılan dönemde; LG_<f>_<d>_ORFLINE.CLOSED (0 açık), LINETYPE, STOCKREF ve ORFICHE.CANCELLED açık sipariş (3079 kullanım okuması)",
            "LG_<f>_PROJECT.LOGICALREF, CODE, NAME ve Logo Objects proje kartı veri nesnesi (3315; proje_nesnesi ayarı ölçülünce)",
            "LG_<f>_<d>_STFICHE.DOCODE, CANCELLED, SOURCEINDEX, CLIENTREF, INVOICEREF, EDESPATCH, CAPIBLOCK_MODIFIEDDATE; LG_<f>_<d>_STLINE.PRCURR, PRPRICE, ORDFICHEREF, ORDTRANSREF; konsinye TRCODE 4 ve 5 (3345 irsaliye okuması)",
            "LG_<f>_<d>_INVOICE.NETTOTAL (KDV dahil) ve TOTALVAT anlamı: netAmount = NETTOTAL - TOTALVAT, grossAmount = NETTOTAL; CAPIBLOCK_MODIFIEDDATE yardımcının saat diliminde (4154; canlı karşılaştırma bekliyor)",
            "LG_<f>_<d>_INVOICE.TRCODE: satış 7, 8; alış 1; satış iadesi 2, 3; alış iadesi 6; 4, 5, 9 okunmaz (4154; EkoTigerAPI fatura türü listesi)",
            "LG_<f>_<d>_CLFLINE.SIGN (0 borç, 1 alacak), AMOUNT, MODULENR (4 fatura, 5 cari fiş, 7 banka, 10 kasa, 61 çek-senet), DOCODE, TRANNO, TRCURR, CANCELLED (4154; topluluk belgesi, canlı karşılaştırma bekliyor)",
        };

        // 4154: CORE fatura türü -> INVOICE.TRCODE, sabit beyaz liste (parametre değil; Dogrulanmadi'da).
        public static readonly Dictionary<string, string> FaturaTurKodlari = new Dictionary<string, string>
        {
            { "satis", "7, 8" }, { "alis", "1" }, { "satis-iade", "2, 3" }, { "alis-iade", "6" },
        };

        public static string FaturaTurAdi(int trcode)
        {
            foreach (var t in FaturaTurKodlari)
                foreach (var k in t.Value.Split(','))
                    if (int.Parse(k.Trim(), CultureInfo.InvariantCulture) == trcode) return t.Key;
            return null;
        }

        public string FaturaListesi(string tur)
        {
            switch (tur)
            {
                case "satis": return FaturaSatis;
                case "alis": return FaturaAlis;
                case "satis-iade": return FaturaSatisIade;
                case "alis-iade": return FaturaAlisIade;
                default: return null;
            }
        }

        // Kart 3345 a: okunan irsaliye türleri, sabit beyaz liste (parametre değil). 1 satın alma, 3 toptan satış iade, 4 konsinye çıkış iade,
        // 5 konsinye giriş, 6 satın alma iade, 8 toptan satış, 9 konsinye çıkış, 10 konsinye giriş iade (EkoTigerAPI LogoDocController; 4 ve 5 ölçülmedi).
        public const string IrsaliyeTurleri = "1, 3, 4, 5, 6, 8, 9, 10";

        // 4172: dilim dosyaları (Ek*.cs) kendi SQL metnini bu iki adla kurar: LG_<firma>_<tablo> ve LG_<firma>_<dönem>_<tablo>.
        public readonly Func<string, string> FirmaTablosu, DonemTablosu;

        // 4636 C: teklif başlığı okumasında proje kodu (teklif_proje_alani ayarı doluyken).
        public bool TeklifProjesi;
        public string TeklifSorgusu(bool refIle)
        {
            return TeklifProjesi ? (refIle ? TeklifRefIleProjeli : TeklifProjeli) : (refIle ? TeklifRefIle : Teklif);
        }

        public Sorgular(int firma, int donem)
        {
            Func<string, string> f = t => "LG_" + firma.ToString("000", CultureInfo.InvariantCulture) + "_" + t;
            Func<string, string> d = t => "LG_" + firma.ToString("000", CultureInfo.InvariantCulture) + "_" + donem.ToString("00", CultureInfo.InvariantCulture) + "_" + t;
            FirmaTablosu = f;
            DonemTablosu = d;
            var satirKodu = "CASE WHEN L.LINETYPE = 4 THEN S.CODE ELSE I.CODE END";
            var kodBirlesimi = " LEFT JOIN " + f("ITEMS") + " I ON I.LOGICALREF = L.STOCKREF LEFT JOIN " + f("SRVCARD") + " S ON S.LOGICALREF = L.STOCKREF";

            MalzemeRef = "SELECT LOGICALREF FROM " + f("ITEMS") + " WHERE CODE = @kod";
            var malzemeAlanlari = "SELECT I.LOGICALREF, I.CODE, I.NAME, I.CARDTYPE, I.SPECODE, I.NAME3, I.NAME4, U.CODE, I.ACTIVE FROM " + f("ITEMS") + " I LEFT JOIN "
                + f("UNITSETF") + " U ON U.LOGICALREF = I.UNITSETREF WHERE ";
            Malzeme = malzemeAlanlari + "I.CODE = @kod";
            MalzemeRefIle = malzemeAlanlari + "I.LOGICALREF = @ref";
            MalzemeKodlari = "SELECT CODE FROM " + f("ITEMS") + " ORDER BY CODE";
            MalzemeKartlari = "SELECT TOP (@enCok) I.LOGICALREF, I.CODE, I.NAME, I.CARDTYPE, I.SPECODE, I.NAME3, I.NAME4, U.CODE, I.ACTIVE FROM " + f("ITEMS") + " I LEFT JOIN "
                + f("UNITSETF") + " U ON U.LOGICALREF = I.UNITSETREF WHERE I.LOGICALREF > @son ORDER BY I.LOGICALREF";
            // 3080 a: tek kart canlı araması; kullanım dışı kart gelmez. LIKE deseni parametredir (SqlOkuma.Desen kaçırır).
            MalzemeAra = "SELECT TOP (@enCok) I.LOGICALREF, I.CODE, I.NAME, I.CARDTYPE, I.SPECODE, I.NAME3, I.NAME4, U.CODE, I.ACTIVE FROM " + f("ITEMS") + " I LEFT JOIN "
                + f("UNITSETF") + " U ON U.LOGICALREF = I.UNITSETREF WHERE I.ACTIVE = 0 AND (I.CODE LIKE @desen ESCAPE '\\' OR I.NAME LIKE @desen ESCAPE '\\') ORDER BY I.CODE";
            StokToplamlari = "SELECT T.STOCKREF, I.CODE, T.INVENNO, T.ONHAND FROM " + d("GNTOTST") + " T JOIN " + f("ITEMS") + " I ON I.LOGICALREF = T.STOCKREF"
                + " WHERE T.INVENNO >= 0 AND T.STOCKREF IN (SELECT TOP (@enCok) LOGICALREF FROM " + f("ITEMS") + " WHERE LOGICALREF > @son ORDER BY LOGICALREF)"
                + " ORDER BY T.STOCKREF, T.INVENNO";
            // 3079 a: kart başına son hareket tarihi ve açık sipariş (alış ya da satış, iptal değil, satırı kapanmamış). Sayfa kart sırasıyladır.
            MalzemeKullanimlari = "SELECT TOP (@enCok) I.LOGICALREF, I.CODE, (SELECT MAX(L.DATE_) FROM " + d("STLINE") + " L WHERE L.STOCKREF = I.LOGICALREF AND L.LINETYPE = 0"
                + " AND L.CANCELLED = 0), CASE WHEN EXISTS (SELECT 1 FROM " + d("ORFLINE") + " L JOIN " + d("ORFICHE") + " O ON O.LOGICALREF = L.ORDFICHEREF"
                + " WHERE L.STOCKREF = I.LOGICALREF AND L.LINETYPE = 0 AND L.CLOSED = 0 AND O.CANCELLED = 0) THEN 1 ELSE 0 END FROM " + f("ITEMS") + " I"
                + " WHERE I.LOGICALREF > @son ORDER BY I.LOGICALREF";
            var cariAlanlari = "SELECT TOP (@enCok) LOGICALREF, CODE, DEFINITION_, CARDTYPE, TAXNR, TCKNO, TAXOFFICE, ADDR1, ADDR2, TOWN, CITY, POSTCODE, TELNRS1, EMAILADDR, ACTIVE FROM "
                + f("CLCARD");
            // LIKE deseni parametredir; %, _ ve [ yardımcıda kaçırılır (SqlOkuma.Desen).
            CariAra = cariAlanlari + " WHERE ACTIVE = 0 AND (CODE LIKE @desen ESCAPE '\\' OR DEFINITION_ LIKE @desen ESCAPE '\\' OR TAXNR = @tam OR TCKNO = @tam) ORDER BY CODE";
            Cari = cariAlanlari + " WHERE CODE = @kod";
            BirimSetleri = "SELECT CODE, NAME FROM " + f("UNITSETF") + " ORDER BY CODE";
            Ambarlar = "SELECT NR, NAME FROM L_CAPIWHOUSE WHERE FIRMNR = @firma ORDER BY NR";
            Cariler = "SELECT CODE, DEFINITION_ FROM " + f("CLCARD") + " WHERE ACTIVE = 0 ORDER BY CODE";
            CariRef = "SELECT LOGICALREF FROM " + f("CLCARD") + " WHERE CODE = @kod";
            // 3315: DOĞRULANMADI, tablo ve sütun adları gerçek Logo'da ölçülecek; proje uçları proje_nesnesi yazılmadan çalışmaz.
            Proje = "SELECT LOGICALREF, CODE, NAME FROM " + f("PROJECT") + " WHERE CODE = @kod";
            Hizmet = "SELECT LOGICALREF, CODE, DEFINITION_, ACTIVE FROM " + f("SRVCARD") + " WHERE CODE = @kod AND CARDTYPE = @tur";
            HizmetRefIle = "SELECT LOGICALREF, CODE, DEFINITION_, ACTIVE FROM " + f("SRVCARD") + " WHERE LOGICALREF = @ref AND CARDTYPE = @tur";
            var siparisBasligi = "SELECT O.LOGICALREF, O.FICHENO, O.STATUS, O.CANCELLED, C.CODE, O.NETTOTAL, O.TRCURR, O.TRRATE FROM " + d("ORFICHE")
                + " O LEFT JOIN " + f("CLCARD") + " C ON C.LOGICALREF = O.CLIENTREF WHERE O.TRCODE = @tr AND ";
            Siparis = siparisBasligi + "O.FICHENO = @no";
            SiparisRefIle = siparisBasligi + "O.LOGICALREF = @ref";
            SiparisSatirlari = "SELECT L.LOGICALREF, L.LINETYPE, " + satirKodu + ", L.AMOUNT, L.CLOSED, L.OFFTRANSREF FROM " + d("ORFLINE") + " L" + kodBirlesimi
                + " WHERE L.ORDFICHEREF = @ref ORDER BY L.LOGICALREF";
            MalKabul = "SELECT TOP (@enCok) L.LOGICALREF, L.ORDTRANSREF, L.ORDFICHEREF, F.FICHENO, I.CODE, L.AMOUNT, U.CODE FROM " + d("STLINE") + " L JOIN "
                + d("STFICHE") + " F ON F.LOGICALREF = L.STFICHEREF LEFT JOIN " + f("ITEMS") + " I ON I.LOGICALREF = L.STOCKREF LEFT JOIN " + f("UNITSETL")
                + " U ON U.LOGICALREF = L.UOMREF WHERE F.TRCODE = 1 AND L.IOCODE = 1 AND L.LINETYPE = 0 AND L.ORDTRANSREF > 0 AND L.LOGICALREF > @son ORDER BY L.LOGICALREF";
            // 3472: tür ve iptal bilgisi cevaptadır (iade ve iptal fatura ayrılabilsin).
            Faturalar = "SELECT DISTINCT V.LOGICALREF, V.FICHENO, V.TRCODE, V.CANCELLED FROM " + d("STLINE") + " L JOIN " + d("INVOICE")
                + " V ON V.LOGICALREF = L.INVOICEREF WHERE L.ORDFICHEREF = @ref AND L.INVOICEREF > 0 ORDER BY V.LOGICALREF";
            Talep = "SELECT LOGICALREF, FICHENO, STATUS FROM " + d("DEMANDFICHE") + " WHERE FICHENO = @no";
            TalepSatirlari = "SELECT LOGICALREF, STATUS, AMOUNT, MEETAMNT FROM " + d("DEMANDLINE") + " WHERE LOGICALREF IN ({0})";
            var karsilama = "SELECT P.LOGICALREF, P.CHILDREF, P.DEMANDLINEREF, P.MEETAMNT FROM " + d("DEMANDPEGGING") + " P ";
            Karsilamalar = karsilama + "JOIN " + d("ORFLINE") + " L ON L.LOGICALREF = P.CHILDREF WHERE P.LINETYPE = 4 AND L.ORDFICHEREF = @ref ORDER BY P.LOGICALREF";
            KarsilamaBul = karsilama + "WHERE P.LINETYPE = 4 AND P.DEMANDLINEREF = @talep AND P.CHILDREF = @siparis";
            // 3391: bir cari birden fazla CRM müşterisine bağlı olabilir; teklif ilkini kullanır. 3391-2: Logo'da "varsayılan" işaretli bağ
            // (DEFAULTFLG) önce gelir, sonra bağ kaydının oluşma sırası; pasif CRM müşterisi (ACTIVE <> 0) listelenmez (EkoTigerAPI ile aynı).
            var crmBagliCari = "FROM LG_CVARPASG A JOIN LG_CSTVND S ON S.LOGICALREF = A.CSTVNDREF JOIN " + f("CLCARD")
                + " C ON C.LOGICALREF = A.ARPREF WHERE A.FIRMNO = @firma AND S.ACTIVE = 0";
            var crmBagi = crmBagliCari + " AND C.CODE = @kod ORDER BY A.DEFAULTFLG DESC, A.LOGICALREF";
            SatisMusterisi = "SELECT TOP 1 S.CODE " + crmBagi;
            SatisMusterileri = "SELECT TOP " + LogoYardimcisi.SatisMusterileri.Sinir + " S.CODE, COUNT(*) OVER () " + crmBagi;
            // 4764: CRM müşterisi olan bütün cari kodları tek okumada; bağ koşulu yukarıdakiyle aynıdır.
            CrmCarileri = "SELECT DISTINCT C.CODE " + crmBagliCari + " ORDER BY C.CODE";
            var teklifBasligi = "SELECT T.LOGICALREF, T.FICHENO, T.STATUS, C.CODE, T.NETTOTAL, T.TRCURR, T.TRRATE, T.CANCELLED FROM " + f("PURCHOFFER") + " T LEFT JOIN "
                + f("CLCARD") + " C ON C.LOGICALREF = T.CLIENTREF WHERE T.TRCODE = 1 AND ";
            Teklif = teklifBasligi + "T.FICHENO = @no";
            TeklifRefIle = teklifBasligi + "T.LOGICALREF = @ref";
            // 4636 C: proje kodu yalnız teklif_proje_alani ayarı doluyken okunur; ayar boşken sorgu eskisi gibidir (PROJECTREF ölçülmedi).
            var projeliBaslik = "SELECT T.LOGICALREF, T.FICHENO, T.STATUS, C.CODE, T.NETTOTAL, T.TRCURR, T.TRRATE, T.CANCELLED, PR.CODE FROM " + f("PURCHOFFER") + " T LEFT JOIN "
                + f("CLCARD") + " C ON C.LOGICALREF = T.CLIENTREF LEFT JOIN " + f("PROJECT") + " PR ON PR.LOGICALREF = T.PROJECTREF WHERE T.TRCODE = 1 AND ";
            TeklifProjeli = projeliBaslik + "T.FICHENO = @no";
            TeklifRefIleProjeli = projeliBaslik + "T.LOGICALREF = @ref";
            TeklifSatirlari = "SELECT L.LOGICALREF, L.LINETYPE, " + satirKodu + ", L.AMOUNT, L.PRICE, L.VAT, L.DISCPER, U.CODE, L.ORDEREDAMOUNT, L.PRCURR, L.PRPRICE, L.CANCELLED FROM "
                + f("PURCHOFFERLN") + " L" + kodBirlesimi + " LEFT JOIN " + f("UNITSETL") + " U ON U.LOGICALREF = L.UOMREF WHERE L.ORDFICHEREF = @ref ORDER BY L.LOGICALREF";
            MalzemeFisi = "SELECT LOGICALREF, FICHENO FROM " + d("STFICHE") + " WHERE FICHENO = @no AND TRCODE = @tr";
            // 2961-D4: iptal satır ve malzeme dışı satır (LINETYPE <> 0) gelmez; fişsiz satırın fiş numarası boş kalır.
            MalzemeHareketleri = "SELECT TOP (@enCok) L.LOGICALREF, L.DATE_, L.TRCODE, L.IOCODE, F.FICHENO, L.AMOUNT, L.SOURCEINDEX, U.CODE FROM " + d("STLINE") + " L LEFT JOIN "
                + d("STFICHE") + " F ON F.LOGICALREF = L.STFICHEREF LEFT JOIN " + f("UNITSETL") + " U ON U.LOGICALREF = L.UOMREF"
                + " WHERE L.STOCKREF = @malzeme AND L.LINETYPE = 0 AND L.CANCELLED = 0 AND L.LOGICALREF > @son ORDER BY L.LOGICALREF";
            // 3204: aynı satırlar en yeniden geriye; @once 0 ise üst sınır yok.
            MalzemeHareketleriGeriye = "SELECT TOP (@enCok) L.LOGICALREF, L.DATE_, L.TRCODE, L.IOCODE, F.FICHENO, L.AMOUNT, L.SOURCEINDEX, U.CODE FROM " + d("STLINE") + " L LEFT JOIN "
                + d("STFICHE") + " F ON F.LOGICALREF = L.STFICHEREF LEFT JOIN " + f("UNITSETL") + " U ON U.LOGICALREF = L.UOMREF"
                + " WHERE L.STOCKREF = @malzeme AND L.LINETYPE = 0 AND L.CANCELLED = 0 AND (@once = 0 OR L.LOGICALREF < @once) ORDER BY L.LOGICALREF DESC";
            SonAlisFiyatlari = "SELECT TOP (@enCok) L.LOGICALREF, L.DATE_, C.CODE, V.FICHENO, L.AMOUNT, U.CODE, L.PRICE, L.PRCURR, L.PRPRICE FROM " + d("STLINE") + " L JOIN "
                + d("INVOICE") + " V ON V.LOGICALREF = L.INVOICEREF LEFT JOIN " + f("CLCARD") + " C ON C.LOGICALREF = L.CLIENTREF LEFT JOIN " + f("UNITSETL")
                + " U ON U.LOGICALREF = L.UOMREF WHERE L.STOCKREF = @malzeme AND L.LINETYPE = 0 AND L.TRCODE = 1 AND L.CANCELLED = 0 AND L.INVOICEREF > 0"
                + " ORDER BY L.DATE_ DESC, L.LOGICALREF DESC";
            // 3384-c: aynı süzgeç, bütün kartlar; malzeme kodu kart tablosundan, sıra kayıt numarasıyla (imleç).
            TopluAlisFiyatlari = "SELECT TOP (@enCok) L.LOGICALREF, L.DATE_, C.CODE, V.FICHENO, L.AMOUNT, U.CODE, L.PRICE, L.PRCURR, L.PRPRICE, I.CODE FROM " + d("STLINE") + " L JOIN "
                + d("INVOICE") + " V ON V.LOGICALREF = L.INVOICEREF JOIN " + f("ITEMS") + " I ON I.LOGICALREF = L.STOCKREF LEFT JOIN " + f("CLCARD")
                + " C ON C.LOGICALREF = L.CLIENTREF LEFT JOIN " + f("UNITSETL") + " U ON U.LOGICALREF = L.UOMREF"
                + " WHERE L.LINETYPE = 0 AND L.TRCODE = 1 AND L.CANCELLED = 0 AND L.INVOICEREF > 0 AND L.LOGICALREF > @son ORDER BY L.LOGICALREF";
            // 2987: yalnız satın alma siparişi (TRCODE 2, parametre değil sabit); satır adı hizmette hizmet kartından, malzemede malzeme kartından.
            // 3360 a: Logo'da belge araması. Kolon adları EkoTigerAPI'nin canlıda çalışan aramalarıyla aynı (SalesController orders, LogoDocController
            // demands, ProjectController list, SalesOfferController). LIKE deseni parametredir (Desen kaçırır); satır eşleşmesi başlıkta EXISTS ile aranır.
            var es = " ESCAPE '\\'";
            Func<string, string> benzer = a => a + " LIKE @desen" + es;
            var siparisSatiri = "(L.LINETYPE <> 4 AND (" + benzer("I.CODE") + " OR " + benzer("I.NAME") + ")) OR (L.LINETYPE = 4 AND (" + benzer("S.CODE") + " OR "
                + benzer("S.DEFINITION_") + ")) OR " + benzer("L.LINEEXP");
            // 4667: talep satırı türüyle okunur: malzeme (0; tür boşsa da) ITEMS'tan, hizmet (4) SRVCARD'dan; başka türde kart aranmaz. ITEMREF hizmet
            // satırında hizmet kartının kaydıdır; türsüz okuma aynı numaralı alakasız malzemeyi gösterirdi. LINETYPE yoksa (207) türsüz sorgu.
            var talepMalzeme = "(L.LINETYPE = 0 OR L.LINETYPE IS NULL)";
            var talepSatiri = "(" + talepMalzeme + " AND (" + benzer("I.CODE") + " OR " + benzer("I.NAME") + ")) OR (L.LINETYPE = 4 AND (" + benzer("S.CODE") + " OR "
                + benzer("S.DEFINITION_") + "))";
            var talepBirlesimi = " LEFT JOIN " + f("ITEMS") + " I ON I.LOGICALREF = L.ITEMREF AND " + talepMalzeme + " LEFT JOIN " + f("SRVCARD")
                + " S ON S.LOGICALREF = L.ITEMREF AND L.LINETYPE = 4";
            var talepSatiriTursuz = benzer("I.CODE") + " OR " + benzer("I.NAME");
            var talepBirlesimiTursuz = " LEFT JOIN " + f("ITEMS") + " I ON I.LOGICALREF = L.ITEMREF";
            Func<string, string, string, string, string, string> baslikAramasi = (baslik, tabloSatir, birlesim, fisRef, satirKosulu) =>
                " AND H.DATE_ >= @baslangic AND (" + benzer("H.FICHENO") + " OR " + benzer("H.DOCODE") + " OR " + benzer("PR.CODE") + " OR " + benzer("PR.NAME")
                + baslik + " OR EXISTS (SELECT 1 FROM " + tabloSatir + " L" + birlesim + " WHERE L." + fisRef + " = H.LOGICALREF AND (" + satirKosulu + ")))"
                + " ORDER BY H.DATE_ DESC, H.LOGICALREF DESC";
            var cariBasligi = " OR " + benzer("C.CODE") + " OR " + benzer("C.DEFINITION_") + " OR " + benzer("H.GENEXP1");
            var siparisAlanlari = "SELECT TOP (@enCok) H.LOGICALREF, H.FICHENO, H.DOCODE, H.DATE_, C.CODE, C.DEFINITION_, PR.CODE, PR.NAME, H.GENEXP1, H.NETTOTAL, H.TRCURR, H.CANCELLED FROM ";
            var cariProje = " H LEFT JOIN " + f("CLCARD") + " C ON C.LOGICALREF = H.CLIENTREF LEFT JOIN " + f("PROJECT") + " PR ON PR.LOGICALREF = H.PROJECTREF";
            Func<int, string> siparisAramasi = tr => siparisAlanlari + d("ORFICHE") + cariProje
                + " WHERE H.TRCODE = " + tr.ToString(CultureInfo.InvariantCulture) + baslikAramasi(cariBasligi, d("ORFLINE"), kodBirlesimi, "ORDFICHEREF", siparisSatiri);
            BelgeAraSatisSiparisi = siparisAramasi(1);
            BelgeAraSatinAlmaSiparisi = siparisAramasi(2);
            BelgeAraTeklif = siparisAlanlari + f("PURCHOFFER") + cariProje
                + " WHERE H.TRCODE = 1" + baslikAramasi(cariBasligi, f("PURCHOFFERLN"), kodBirlesimi, "ORDFICHEREF", siparisSatiri);
            var talepAramasi = "SELECT TOP (@enCok) H.LOGICALREF, H.FICHENO, H.DOCODE, H.DATE_, NULL, NULL, PR.CODE, PR.NAME, NULL, NULL, NULL, 0 FROM " + d("DEMANDFICHE")
                + " H LEFT JOIN " + f("PROJECT") + " PR ON PR.LOGICALREF = H.PROJECTREF WHERE 1 = 1";
            BelgeAraTalep = talepAramasi + baslikAramasi("", d("DEMANDLINE"), talepBirlesimi, "DEMANDFICHEREF", talepSatiri);
            BelgeAraTalepTursuz = talepAramasi + baslikAramasi("", d("DEMANDLINE"), talepBirlesimiTursuz, "DEMANDFICHEREF", talepSatiriTursuz);
            // 4290: aynı kod iki kez seçilir (belge no ve proje kodu sütunu); ikincisi takma adlı, sütunlar önekli. Takma adsız tekrar ORDER BY'da
            // SQL Server'da "Ambiguous column name" (209) verir; Testler T_sorgu_secim_listesinde_takma_adsiz_ayni_sutun_yok bunu tutar.
            BelgeAraProje = "SELECT TOP (@enCok) P.LOGICALREF, P.CODE, NULL, NULL, NULL, NULL, P.CODE AS PROJE_KODU, P.NAME, NULL, NULL, NULL, P.ACTIVE FROM " + f("PROJECT")
                + " P WHERE " + benzer("P.CODE") + " OR " + benzer("P.NAME") + " ORDER BY P.CODE";
            var satirAlanlari = "SELECT L.{0}, L.LOGICALREF, " + satirKodu + ", CASE WHEN L.LINETYPE = 4 THEN S.DEFINITION_ ELSE I.NAME END, L.AMOUNT, U.CODE, L.LINEEXP FROM ";
            var birimBirlesimi = " LEFT JOIN " + f("UNITSETL") + " U ON U.LOGICALREF = L.UOMREF";
            BelgeSatirSiparis = string.Format(CultureInfo.InvariantCulture, satirAlanlari, "ORDFICHEREF") + d("ORFLINE") + " L" + kodBirlesimi + birimBirlesimi
                + " WHERE L.ORDFICHEREF IN ({0}) AND (" + siparisSatiri + ") ORDER BY L.ORDFICHEREF, L.LOGICALREF";
            BelgeSatirTeklif = string.Format(CultureInfo.InvariantCulture, satirAlanlari, "ORDFICHEREF") + f("PURCHOFFERLN") + " L" + kodBirlesimi + birimBirlesimi
                + " WHERE L.ORDFICHEREF IN ({0}) AND (" + siparisSatiri + ") ORDER BY L.ORDFICHEREF, L.LOGICALREF";
            BelgeSatirTalep = "SELECT L.DEMANDFICHEREF, L.LOGICALREF, CASE WHEN L.LINETYPE = 4 THEN S.CODE ELSE I.CODE END, CASE WHEN L.LINETYPE = 4 THEN S.DEFINITION_ ELSE I.NAME END,"
                + " L.AMOUNT, NULL, NULL FROM " + d("DEMANDLINE") + " L" + talepBirlesimi + " WHERE L.DEMANDFICHEREF IN ({0}) AND (" + talepSatiri + ") ORDER BY L.DEMANDFICHEREF, L.LOGICALREF";
            BelgeSatirTalepTursuz = "SELECT L.DEMANDFICHEREF, L.LOGICALREF, I.CODE, I.NAME, L.AMOUNT, NULL, NULL FROM " + d("DEMANDLINE") + " L" + talepBirlesimiTursuz
                + " WHERE L.DEMANDFICHEREF IN ({0}) AND (" + talepSatiriTursuz + ") ORDER BY L.DEMANDFICHEREF, L.LOGICALREF";
            SiparisIcerikBasligi = "SELECT O.LOGICALREF, O.FICHENO, O.DATE_, C.CODE, O.TRCURR, O.TRRATE, O.STATUS, O.CANCELLED FROM " + d("ORFICHE")
                + " O LEFT JOIN " + f("CLCARD") + " C ON C.LOGICALREF = O.CLIENTREF WHERE O.TRCODE = 2 AND O.FICHENO = @no";
            SiparisIcerikSatirlari = "SELECT L.LOGICALREF, L.LINETYPE, " + satirKodu + ", CASE WHEN L.LINETYPE = 4 THEN S.DEFINITION_ ELSE I.NAME END, L.AMOUNT, U.CODE,"
                + " L.PRICE, L.PRPRICE, L.VAT, L.DUEDATE, L.LINEEXP, L.CLOSED FROM " + d("ORFLINE") + " L" + kodBirlesimi + " LEFT JOIN " + f("UNITSETL")
                + " U ON U.LOGICALREF = L.UOMREF WHERE L.ORDFICHEREF = @ref ORDER BY L.LOGICALREF";
            // 3007: satır birimi; birimi okunamayan satır listede yoktur (Logo'da açılmış siparişte düzenleme reddeder, CORE siparişinde birim yazılır).
            SiparisSatirBirimleri = "SELECT L.LOGICALREF, U.CODE FROM " + d("ORFLINE") + " L JOIN " + f("UNITSETL")
                + " U ON U.LOGICALREF = L.UOMREF WHERE L.ORDFICHEREF = @ref";
            // 3345 a: yalnız eşleşme ve gösterim alanları; sevk adresi, taşıyıcı, plaka ve şoför okunmaz (Risk K3).
            var irsaliyeBasligi = "SELECT TOP (@enCok) F.LOGICALREF, F.TRCODE, F.FICHENO, F.DOCODE, F.DATE_, F.CANCELLED, F.SOURCEINDEX, C.CODE, C.DEFINITION_, V.FICHENO,"
                + " F.EDESPATCH, F.CAPIBLOCK_MODIFIEDDATE FROM " + d("STFICHE") + " F LEFT JOIN " + f("CLCARD") + " C ON C.LOGICALREF = F.CLIENTREF LEFT JOIN "
                + d("INVOICE") + " V ON V.LOGICALREF = F.INVOICEREF WHERE F.TRCODE IN (" + IrsaliyeTurleri + ") AND F.DATE_ >= @baslangic AND ";
            IrsaliyeBasliklari = irsaliyeBasligi + "F.LOGICALREF > @son ORDER BY F.LOGICALREF";
            DegisenIrsaliyeler = irsaliyeBasligi + "(F.CAPIBLOCK_MODIFIEDDATE > @sonra OR (F.CAPIBLOCK_MODIFIEDDATE = @sonra AND F.LOGICALREF > @son))"
                + " ORDER BY F.CAPIBLOCK_MODIFIEDDATE, F.LOGICALREF";
            IrsaliyeRefleriSorgusu = "SELECT LOGICALREF FROM " + d("STFICHE") + " WHERE TRCODE IN (" + IrsaliyeTurleri + ") AND DATE_ >= @baslangic";
            IrsaliyeSatirlari = "SELECT L.LOGICALREF, L.STFICHEREF, I.CODE, I.NAME, L.AMOUNT, U.CODE, L.PRICE, L.PRCURR, L.PRPRICE, L.ORDFICHEREF, L.ORDTRANSREF, O.FICHENO FROM "
                + d("STLINE") + " L LEFT JOIN " + f("ITEMS") + " I ON I.LOGICALREF = L.STOCKREF LEFT JOIN " + f("UNITSETL") + " U ON U.LOGICALREF = L.UOMREF LEFT JOIN "
                + d("ORFICHE") + " O ON O.LOGICALREF = L.ORDFICHEREF WHERE L.LINETYPE = 0 AND L.STFICHEREF IN ({0}) ORDER BY L.LOGICALREF";
            MalzemeFisiSatirlari = "SELECT L.LOGICALREF, L.LINETYPE, I.CODE, L.AMOUNT FROM " + d("STLINE") + " L LEFT JOIN " + f("ITEMS")
                + " I ON I.LOGICALREF = L.STOCKREF WHERE L.STFICHEREF = @ref ORDER BY L.LOGICALREF";
            // 4154: fatura başlığı; tür kodları sabit listeden (parametre değil). Değişenler irsaliye "değişenler" kalıbıyla.
            Func<string, string> faturaBasligi = kodlar => "SELECT TOP (@enCok) V.LOGICALREF, V.TRCODE, V.FICHENO, V.DATE_, C.CODE, V.TRCURR, V.NETTOTAL, V.TOTALVAT,"
                + " V.CANCELLED, V.CAPIBLOCK_MODIFIEDDATE FROM " + d("INVOICE") + " V LEFT JOIN " + f("CLCARD") + " C ON C.LOGICALREF = V.CLIENTREF WHERE V.TRCODE IN ("
                + kodlar + ") AND V.DATE_ >= @baslangic AND ";
            const string faturaSirasi = "V.LOGICALREF > @son ORDER BY V.LOGICALREF";
            FaturaSatis = faturaBasligi(FaturaTurKodlari["satis"]) + faturaSirasi;
            FaturaAlis = faturaBasligi(FaturaTurKodlari["alis"]) + faturaSirasi;
            FaturaSatisIade = faturaBasligi(FaturaTurKodlari["satis-iade"]) + faturaSirasi;
            FaturaAlisIade = faturaBasligi(FaturaTurKodlari["alis-iade"]) + faturaSirasi;
            DegisenFaturalar = faturaBasligi(string.Join(", ", FaturaTurKodlari.Values))
                + "(V.CAPIBLOCK_MODIFIEDDATE > @sonra OR (V.CAPIBLOCK_MODIFIEDDATE = @sonra AND V.LOGICALREF > @son)) ORDER BY V.CAPIBLOCK_MODIFIEDDATE, V.LOGICALREF";
            CariHareketleri = "SELECT TOP (@enCok) L.LOGICALREF, C.CODE, L.DATE_, L.MODULENR, L.DOCODE, L.TRANNO, L.SIGN, L.AMOUNT, L.TRCURR FROM " + d("CLFLINE")
                + " L LEFT JOIN " + f("CLCARD") + " C ON C.LOGICALREF = L.CLIENTREF WHERE L.CANCELLED = 0 AND L.DATE_ >= @baslangic AND L.LOGICALREF > @son ORDER BY L.LOGICALREF";
        }

        public IEnumerable<string> Hepsi()
        {
            foreach (var a in GetType().GetFields())
                if (a.FieldType == typeof(string) && !a.IsStatic) yield return (string)a.GetValue(this);
        }

        static readonly Regex Yazma = new Regex(@"\b(INSERT|UPDATE|DELETE|MERGE|EXEC|EXECUTE|DROP|ALTER|CREATE|TRUNCATE|INTO|GRANT|DENY|REVOKE|BACKUP|RESTORE|DBCC|OPENROWSET|OPENQUERY)\b",
            RegexOptions.IgnoreCase);

        // İkinci savunma: SELECT ile başlamayan, ';' taşıyan ya da yazma sözcüğü geçen metin çalıştırılmaz.
        public static void YalnizOkuma(string sql)
        {
            var m = sql.TrimStart();
            if (!m.StartsWith("SELECT ", StringComparison.OrdinalIgnoreCase) || m.IndexOf(';') >= 0 || Yazma.IsMatch(m))
                throw new InvalidOperationException("Yalnız SELECT çalıştırılır.");
        }
    }

    // Üçüncü savunma: her sorgu geri alınan bir transaction içinde koşar; yanlışlıkla yazan bir metin olsa bile kalıcı olmaz.
    // Ayrıca SQL kullanıcısına yalnız okuma yetkisi verilmesi önerilir (kurulum/logo-yardimcisi.md).
    public sealed partial class SqlOkuma : ILogoOkuma
    {
        const int SureSn = 30;
        readonly string baglanti;
        readonly Sorgular q;
        // Test için: teklif başlığı okumasının kullandığı sorgu (ayara göre projeli ya da bugünkü).
        internal string TeklifBasligiSorgusu(bool refIle) { return q.TeklifSorgusu(refIle); }
        readonly int firma;
        readonly int acikDonem;

        public SqlOkuma(Ayar ayar)
        {
            baglanti = ayar.SqlBaglanti;
            q = new Sorgular(ayar.FirmaNo, ayar.DonemNo);
            q.SistemVeritabani = ayar.SistemVeritabani;
            q.TeklifProjesi = ayar.TeklifProjeAlani != null;
            firma = ayar.FirmaNo;
            acikDonem = ayar.DonemNo;
        }

        // 4154: önceki dönemin tablosu (period); açık dönem ya da 0 ayardaki sorgulardır.
        Sorgular DonemSorgulari(int donem)
        {
            if (donem <= 0 || donem == acikDonem) return q;
            var d = new Sorgular(firma, donem);
            d.SistemVeritabani = q.SistemVeritabani;
            return d;
        }

        List<object[]> Sorgula(string sql, params SqlParameter[] p)
        {
            Sorgular.YalnizOkuma(sql);
            var sonuc = new List<object[]>();
            using (var c = new SqlConnection(baglanti))
            {
                c.Open();
                using (var t = c.BeginTransaction(IsolationLevel.ReadCommitted))
                {
                    using (var k = new SqlCommand(sql, c, t))
                    {
                        k.CommandTimeout = SureSn;
                        k.Parameters.AddRange(p);
                        using (var r = k.ExecuteReader())
                            while (r.Read())
                            {
                                var s = new object[r.FieldCount];
                                r.GetValues(s);
                                for (var i = 0; i < s.Length; i++) if (s[i] == DBNull.Value) s[i] = null;
                                sonuc.Add(s);
                            }
                    }
                    t.Rollback();
                }
            }
            return sonuc;
        }

        static SqlParameter P(string ad, object deger)
        {
            return new SqlParameter(ad, deger);
        }

        static string Metin(object o)
        {
            if (o == null) return null;
            var m = Convert.ToString(o, CultureInfo.InvariantCulture).Trim();
            return m == "" ? null : m;
        }

        static int Tam(object o)
        {
            return o == null ? 0 : Convert.ToInt32(o, CultureInfo.InvariantCulture);
        }

        // Logo miktar kolonları float'tır; Convert.ToDecimal(double) 15 anlamlı basamağa yuvarlar (0.1 -> 0.1).
        static decimal Ondalik(object o)
        {
            return o == null ? 0m : Convert.ToDecimal(o, CultureInfo.InvariantCulture);
        }

        int Ilk(string sql, params SqlParameter[] p)
        {
            var l = Sorgula(sql, p);
            return l.Count == 0 ? 0 : Tam(l[0][0]);
        }

        public int MalzemeRef(string kod)
        {
            return Ilk(q.MalzemeRef, P("@kod", kod));
        }

        public MalzemeKaydi Malzeme(string kod) { return MalzemeOku(Sorgula(q.Malzeme, P("@kod", kod))); }
        public MalzemeKaydi MalzemeRefIle(int kayit) { return MalzemeOku(Sorgula(q.MalzemeRefIle, P("@ref", kayit))); }

        static MalzemeKaydi MalzemeOku(List<object[]> l)
        {
            if (l.Count == 0) return null;
            var s = l[0];
            var k = new MalzemeKaydi();
            k.Ref = Tam(s[0]);
            k.Kod = Metin(s[1]);
            k.Ad = Metin(s[2]);
            k.KartTuru = Tam(s[3]);
            k.OzelKod = Metin(s[4]);
            k.Aciklama2 = Metin(s[5]);
            k.Aciklama3 = Metin(s[6]);
            k.BirimSeti = Metin(s[7]);
            k.Pasif = Bayrak(s[8]);
            return k;
        }

        List<KodAd> KodAdlar(string sql, params SqlParameter[] p)
        {
            var l = new List<KodAd>();
            foreach (var s in Sorgula(sql, p))
            {
                var k = new KodAd();
                k.Kod = Metin(s[0]);
                k.Ad = Metin(s[1]);
                if (k.Kod != null) l.Add(k);
            }
            return l;
        }

        public List<KodAd> BirimSetleri() { return KodAdlar(q.BirimSetleri); }

        static bool Bayrak(object o)
        {
            return o != null && Convert.ToInt32(o, CultureInfo.InvariantCulture) != 0;
        }

        public List<MalzemeKaydi> MalzemeKartlari(int sonGorulen, int enCok)
        {
            return KartSatirlari(Sorgula(q.MalzemeKartlari, P("@son", sonGorulen), P("@enCok", enCok)));
        }

        public List<MalzemeKaydi> MalzemeAra(string metin, int enCok)
        {
            return KartSatirlari(Sorgula(q.MalzemeAra, P("@desen", Desen(metin)), P("@enCok", enCok)));
        }

        static List<MalzemeKaydi> KartSatirlari(List<object[]> satirlar)
        {
            var l = new List<MalzemeKaydi>();
            foreach (var s in satirlar)
            {
                var k = new MalzemeKaydi();
                k.Ref = Tam(s[0]);
                k.Kod = Metin(s[1]);
                k.Ad = Metin(s[2]);
                k.KartTuru = Tam(s[3]);
                k.OzelKod = Metin(s[4]);
                k.Aciklama2 = Metin(s[5]);
                k.Aciklama3 = Metin(s[6]);
                k.BirimSeti = Metin(s[7]);
                k.Pasif = Bayrak(s[8]);
                if (k.Kod != null) l.Add(k);
            }
            return l;
        }

        static DateTime Tarih(object o)
        {
            return o == null ? DateTime.MinValue : Convert.ToDateTime(o, CultureInfo.InvariantCulture);
        }

        public List<MalzemeHareketi> MalzemeHareketleri(int malzemeRef, int sonGorulen, int enCok)
        {
            return HareketSatirlari(Sorgula(q.MalzemeHareketleri, P("@malzeme", malzemeRef), P("@son", sonGorulen), P("@enCok", enCok)));
        }

        public List<MalzemeHareketi> MalzemeHareketleriGeriye(int malzemeRef, int once, int enCok)
        {
            return HareketSatirlari(Sorgula(q.MalzemeHareketleriGeriye, P("@malzeme", malzemeRef), P("@once", once), P("@enCok", enCok)));
        }

        static List<MalzemeHareketi> HareketSatirlari(IEnumerable<object[]> satirlar)
        {
            var l = new List<MalzemeHareketi>();
            foreach (var s in satirlar)
            {
                var x = new MalzemeHareketi();
                x.Ref = Tam(s[0]);
                x.Tarih = Tarih(s[1]);
                x.FisTuru = Tam(s[2]);
                x.GirisCikis = Tam(s[3]);
                x.FisNo = Metin(s[4]);
                x.Miktar = Ondalik(s[5]);
                x.AmbarNo = Tam(s[6]);
                x.Birim = Metin(s[7]);
                l.Add(x);
            }
            return l;
        }

        public List<AlisFiyati> SonAlisFiyatlari(int malzemeRef, int enCok)
        {
            var l = new List<AlisFiyati>();
            foreach (var s in Sorgula(q.SonAlisFiyatlari, P("@malzeme", malzemeRef), P("@enCok", enCok)))
            {
                var x = new AlisFiyati();
                x.Ref = Tam(s[0]);
                x.Tarih = Tarih(s[1]);
                x.CariKod = Metin(s[2]);
                x.FaturaNo = Metin(s[3]);
                x.Miktar = Ondalik(s[4]);
                x.Birim = Metin(s[5]);
                x.Fiyat = Ondalik(s[6]);
                x.DovizTuru = Tam(s[7]);
                x.DovizFiyati = Ondalik(s[8]);
                l.Add(x);
            }
            return l;
        }

        public List<AlisFiyati> TopluAlisFiyatlari(int sonGorulen, int enCok)
        {
            var l = new List<AlisFiyati>();
            foreach (var s in Sorgula(q.TopluAlisFiyatlari, P("@son", sonGorulen), P("@enCok", enCok)))
            {
                var x = new AlisFiyati();
                x.Ref = Tam(s[0]);
                x.Tarih = Tarih(s[1]);
                x.CariKod = Metin(s[2]);
                x.FaturaNo = Metin(s[3]);
                x.Miktar = Ondalik(s[4]);
                x.Birim = Metin(s[5]);
                x.Fiyat = Ondalik(s[6]);
                x.DovizTuru = Tam(s[7]);
                x.DovizFiyati = Ondalik(s[8]);
                x.MalzemeKodu = Metin(s[9]);
                l.Add(x);
            }
            return l;
        }

        static DateTime? TarihYa(object o)
        {
            return o == null ? (DateTime?)null : Convert.ToDateTime(o, CultureInfo.InvariantCulture);
        }

        public List<FaturaBasligiKaydi> FaturaBasliklari(string tur, int sonGorulen, DateTime baslangic, int donem, int enCok)
        {
            var sql = DonemSorgulari(donem).FaturaListesi(tur);
            if (sql == null) throw new ArgumentException("Bilinmeyen fatura türü.");
            return FaturaKayitlari(Sorgula(sql, P("@son", sonGorulen), P("@baslangic", baslangic), P("@enCok", enCok)));
        }

        public List<FaturaBasligiKaydi> DegisenFaturalar(DateTime sonra, int sonRef, DateTime baslangic, int enCok)
        {
            return FaturaKayitlari(Sorgula(q.DegisenFaturalar, P("@sonra", sonra), P("@son", sonRef), P("@baslangic", baslangic), P("@enCok", enCok)));
        }

        static List<FaturaBasligiKaydi> FaturaKayitlari(List<object[]> satirlar)
        {
            var l = new List<FaturaBasligiKaydi>();
            foreach (var s in satirlar)
            {
                var b = new FaturaBasligiKaydi();
                b.Ref = Tam(s[0]);
                b.Tur = Tam(s[1]);
                b.FaturaNo = Metin(s[2]);
                b.Tarih = Tarih(s[3]);
                b.CariKodu = Metin(s[4]);
                b.DovizTuru = Tam(s[5]);
                b.Brut = Ondalik(s[6]);
                b.Kdv = Ondalik(s[7]);
                b.Net = b.Brut - b.Kdv;
                b.Iptal = Tam(s[8]) != 0;
                b.Degisme = TarihYa(s[9]);
                l.Add(b);
            }
            return l;
        }

        public List<CariHareketKaydi> CariHareketleri(int sonGorulen, DateTime baslangic, int enCok)
        {
            var l = new List<CariHareketKaydi>();
            foreach (var s in Sorgula(q.CariHareketleri, P("@son", sonGorulen), P("@baslangic", baslangic), P("@enCok", enCok)))
            {
                var h = new CariHareketKaydi();
                h.Ref = Tam(s[0]);
                h.CariKodu = Metin(s[1]);
                h.Tarih = Tarih(s[2]);
                h.Modul = Tam(s[3]);
                h.BelgeNo = Metin(s[4]) ?? Metin(s[5]);
                var tutar = Ondalik(s[7]);
                var alacak = Tam(s[6]) == 1;
                h.Borc = alacak ? 0m : tutar;
                h.Alacak = alacak ? tutar : 0m;
                h.DovizTuru = Tam(s[8]);
                l.Add(h);
            }
            return l;
        }

        // 3360 a: başlık sorgusu belgeleri, ikinci sorgu yalnız bulunan belgelerin eşleşen satırlarını getirir (belge başına tekil).
        public List<BelgeBulgusu> BelgeAra(string tur, string metin, DateTime baslangic, int enCok)
        {
            if (tur != BelgeTurleri.Talep) return BelgeAra(tur, metin, baslangic, enCok, false);
            try { return BelgeAra(tur, metin, baslangic, enCok, false); }
            catch (SqlException h)
            {
                // 4667: LINETYPE sütunu yoksa talep satırı türsüz aranır (eski davranış).
                if (h.Number != 207) throw;
                return BelgeAra(tur, metin, baslangic, enCok, true);
            }
        }

        List<BelgeBulgusu> BelgeAra(string tur, string metin, DateTime baslangic, int enCok, bool tursuz)
        {
            string baslik, satir;
            if (tur == BelgeTurleri.SatisSiparisi) { baslik = q.BelgeAraSatisSiparisi; satir = q.BelgeSatirSiparis; }
            else if (tur == BelgeTurleri.SatinAlmaSiparisi) { baslik = q.BelgeAraSatinAlmaSiparisi; satir = q.BelgeSatirSiparis; }
            else if (tur == BelgeTurleri.Teklif) { baslik = q.BelgeAraTeklif; satir = q.BelgeSatirTeklif; }
            else if (tur == BelgeTurleri.Talep) { baslik = tursuz ? q.BelgeAraTalepTursuz : q.BelgeAraTalep; satir = tursuz ? q.BelgeSatirTalepTursuz : q.BelgeSatirTalep; }
            else if (tur == BelgeTurleri.Proje) { baslik = q.BelgeAraProje; satir = null; }
            else throw new ArgumentException("Bilinmeyen belge türü: " + tur);
            var desen = Desen(metin);
            var l = new List<BelgeBulgusu>();
            var p = new List<SqlParameter> { P("@desen", desen), P("@enCok", enCok) };
            if (tur != BelgeTurleri.Proje) p.Add(P("@baslangic", baslangic));
            foreach (var h in Sorgula(baslik, p.ToArray()))
            {
                var b = new BelgeBulgusu();
                b.Ref = Tam(h[0]);
                b.No = Metin(h[1]);
                b.BelgeNo = Metin(h[2]);
                b.Tarih = TarihYa(h[3]);
                b.CariKod = Metin(h[4]);
                b.CariAd = Metin(h[5]);
                b.ProjeKod = Metin(h[6]);
                b.ProjeAd = Metin(h[7]);
                b.Aciklama = Metin(h[8]);
                b.NetToplam = h[9] == null ? (decimal?)null : Ondalik(h[9]);
                b.DovizTuru = h[10] == null ? (int?)null : Tam(h[10]);
                b.Iptal = Tam(h[11]) != 0;
                l.Add(b);
            }
            if (satir == null || l.Count == 0) return l;
            var adlar = new List<string>();
            var sp = new List<SqlParameter> { P("@desen", desen) };
            for (var i = 0; i < l.Count; i++)
            {
                adlar.Add("@b" + i);
                sp.Add(P("@b" + i, l[i].Ref));
            }
            var harita = new Dictionary<int, BelgeBulgusu>();
            foreach (var x in l) harita[x.Ref] = x;
            foreach (var r in Sorgula(string.Format(CultureInfo.InvariantCulture, satir, string.Join(", ", adlar.ToArray())), sp.ToArray()))
            {
                BelgeBulgusu b;
                if (!harita.TryGetValue(Tam(r[0]), out b)) continue;
                var x = new BulunanSatir();
                x.Ref = Tam(r[1]);
                x.Kod = Metin(r[2]);
                x.Ad = Metin(r[3]);
                x.Miktar = Ondalik(r[4]);
                x.Birim = Metin(r[5]);
                x.Aciklama = Metin(r[6]);
                b.Satirlar.Add(x);
            }
            return l;
        }

        public SiparisIcerigi SatinAlmaSiparisiIcerigi(string no)
        {
            var b = Sorgula(q.SiparisIcerikBasligi, P("@no", no));
            if (b.Count == 0) return null;
            if (b.Count > 1) throw new BirdenCokKayit(no);
            var h = b[0];
            var x = new SiparisIcerigi();
            x.Ref = Tam(h[0]);
            x.No = Metin(h[1]);
            x.Tarih = TarihYa(h[2]);
            x.CariKod = Metin(h[3]);
            x.DovizTuru = Tam(h[4]);
            x.Kur = Ondalik(h[5]);
            x.Durum = Tam(h[6]);
            x.Iptal = Tam(h[7]) != 0;
            foreach (var s in Sorgula(q.SiparisIcerikSatirlari, P("@ref", x.Ref)))
            {
                var r = new SiparisIcerikSatiri();
                r.Ref = Tam(s[0]);
                r.SatirTuru = Tam(s[1]);
                r.Kod = Metin(s[2]);
                r.Ad = Metin(s[3]);
                r.Miktar = Ondalik(s[4]);
                r.Birim = Metin(s[5]);
                r.Fiyat = Ondalik(s[6]);
                r.DovizFiyati = Ondalik(s[7]);
                r.Kdv = Ondalik(s[8]);
                r.Termin = TarihYa(s[9]);
                r.Aciklama = Metin(s[10]);
                r.Kapali = Tam(s[11]) != 0;
                x.Satirlar.Add(r);
            }
            return x;
        }

        public List<StokToplami> StokToplamlari(int sonGorulen, int enCok)
        {
            var l = new List<StokToplami>();
            foreach (var s in Sorgula(q.StokToplamlari, P("@son", sonGorulen), P("@enCok", enCok)))
            {
                var x = new StokToplami();
                x.MalzemeRef = Tam(s[0]);
                x.MalzemeKodu = Metin(s[1]);
                x.AmbarNo = Tam(s[2]);
                x.Miktar = Ondalik(s[3]);
                if (x.MalzemeKodu != null) l.Add(x);
            }
            return l;
        }

        public List<MalzemeKullanimi> MalzemeKullanimlari(int sonGorulen, int enCok)
        {
            var l = new List<MalzemeKullanimi>();
            foreach (var s in Sorgula(q.MalzemeKullanimlari, P("@son", sonGorulen), P("@enCok", enCok)))
            {
                var x = new MalzemeKullanimi();
                x.MalzemeRef = Tam(s[0]);
                x.MalzemeKodu = Metin(s[1]);
                x.SonHareket = TarihYa(s[2]);
                x.AcikSiparis = Tam(s[3]) == 1;
                if (x.MalzemeKodu != null) l.Add(x);
            }
            return l;
        }

        // LIKE'ın özel karakterleri kaçırılır: arama metni desen olarak yorumlanmaz.
        public static string Desen(string metin)
        {
            return "%" + metin.Replace("\\", "\\\\").Replace("%", "\\%").Replace("_", "\\_").Replace("[", "\\[") + "%";
        }

        static CariKaydi CariSatiri(object[] s)
        {
            var c = new CariKaydi();
            c.Ref = Tam(s[0]);
            c.Kod = Metin(s[1]);
            c.Ad = Metin(s[2]);
            c.KartTuru = Tam(s[3]);
            c.VergiNo = Metin(s[4]);
            c.TcNo = Metin(s[5]);
            c.VergiDairesi = Metin(s[6]);
            c.Adres1 = Metin(s[7]);
            c.Adres2 = Metin(s[8]);
            c.Ilce = Metin(s[9]);
            c.Il = Metin(s[10]);
            c.PostaKodu = Metin(s[11]);
            c.Telefon = Metin(s[12]);
            c.EPosta = Metin(s[13]);
            c.Pasif = Bayrak(s[14]);
            return c;
        }

        public List<CariKaydi> CariAra(string metin, int enCok)
        {
            var l = new List<CariKaydi>();
            foreach (var s in Sorgula(q.CariAra, P("@desen", Desen(metin)), P("@tam", metin), P("@enCok", enCok)))
            {
                var c = CariSatiri(s);
                if (c.Kod != null) l.Add(c);
            }
            return l;
        }

        public CariKaydi Cari(string kod)
        {
            var l = Sorgula(q.Cari, P("@kod", kod), P("@enCok", 1));
            return l.Count == 0 ? null : CariSatiri(l[0]);
        }

        public List<string> MalzemeKodlari()
        {
            var l = new List<string>();
            foreach (var s in Sorgula(q.MalzemeKodlari))
            {
                var k = Metin(s[0]);
                if (k != null) l.Add(k);
            }
            return l;
        }
        public List<KodAd> Ambarlar() { return KodAdlar(q.Ambarlar, P("@firma", firma)); }
        public List<KodAd> Cariler() { return KodAdlar(q.Cariler); }
        public int CariRef(string kod) { return Ilk(q.CariRef, P("@kod", kod)); }

        public ProjeKaydi Proje(string kod)
        {
            var l = Sorgula(q.Proje, P("@kod", kod));
            if (l.Count == 0) return null;
            var p = new ProjeKaydi();
            p.Ref = Tam(l[0][0]);
            p.Kod = Metin(l[0][1]);
            p.Ad = Metin(l[0][2]);
            return p;
        }

        public HizmetKaydi Hizmet(string kod, int kartTuru) { return HizmetOku(Sorgula(q.Hizmet, P("@kod", kod), P("@tur", kartTuru))); }
        public HizmetKaydi HizmetRefIle(int kayit, int kartTuru) { return HizmetOku(Sorgula(q.HizmetRefIle, P("@ref", kayit), P("@tur", kartTuru))); }

        static HizmetKaydi HizmetOku(List<object[]> l)
        {
            if (l.Count == 0) return null;
            var k = new HizmetKaydi();
            k.Ref = Tam(l[0][0]);
            k.Kod = Metin(l[0][1]);
            k.Ad = Metin(l[0][2]);
            k.Pasif = Bayrak(l[0][3]);
            return k;
        }

        static FisBasligi SiparisBasligi(List<object[]> l)
        {
            if (l.Count == 0) return null;
            var s = l[0];
            var b = new FisBasligi();
            b.Ref = Tam(s[0]);
            b.No = Metin(s[1]);
            b.Durum = Tam(s[2]);
            b.Iptal = Tam(s[3]) != 0;
            b.CariKod = Metin(s[4]);
            b.NetToplam = Ondalik(s[5]);
            b.DovizTuru = Tam(s[6]);
            b.Kur = Ondalik(s[7]);
            return b;
        }

        public FisBasligi Siparis(string no, int trcode) { return SiparisBasligi(Sorgula(q.Siparis, P("@no", no), P("@tr", trcode))); }
        public FisBasligi SiparisRefIle(int kayit, int trcode) { return SiparisBasligi(Sorgula(q.SiparisRefIle, P("@ref", kayit), P("@tr", trcode))); }

        public List<FisSatiri> SiparisSatirlari(int fisRef)
        {
            var l = new List<FisSatiri>();
            foreach (var s in Sorgula(q.SiparisSatirlari, P("@ref", fisRef)))
            {
                var x = new FisSatiri();
                x.Ref = Tam(s[0]);
                x.SatirTuru = Tam(s[1]);
                x.Kod = Metin(s[2]);
                x.Miktar = Ondalik(s[3]);
                x.Kapali = Tam(s[4]) != 0;
                x.TeklifSatirRef = Tam(s[5]);
                l.Add(x);
            }
            return l;
        }

        public Dictionary<int, string> SiparisSatirBirimleri(int fisRef)
        {
            var d = new Dictionary<int, string>();
            foreach (var s in Sorgula(q.SiparisSatirBirimleri, P("@ref", fisRef)))
            {
                var kod = Metin(s[1]);
                if (!string.IsNullOrEmpty(kod)) d[Tam(s[0])] = kod;
            }
            return d;
        }

        public List<MalKabulSatiri> MalKabul(int sonGorulen, int enCok)
        {
            var l = new List<MalKabulSatiri>();
            foreach (var s in Sorgula(q.MalKabul, P("@son", sonGorulen), P("@enCok", enCok)))
            {
                var x = new MalKabulSatiri();
                x.Ref = Tam(s[0]);
                x.SiparisSatirRef = Tam(s[1]);
                x.SiparisRef = Tam(s[2]);
                x.FisNo = Metin(s[3]);
                x.MalzemeKodu = Metin(s[4]);
                x.Miktar = Ondalik(s[5]);
                x.Birim = Metin(s[6]);
                l.Add(x);
            }
            return l;
        }

        public List<IrsaliyeBasligi> Irsaliyeler(int sonGorulen, DateTime baslangic, int enCok)
        {
            return IrsaliyeSatirlariyla(Sorgula(q.IrsaliyeBasliklari, P("@son", sonGorulen), P("@baslangic", baslangic), P("@enCok", enCok)));
        }

        public List<IrsaliyeBasligi> DegisenIrsaliyeler(DateTime sonra, int sonRef, DateTime baslangic, int enCok)
        {
            return IrsaliyeSatirlariyla(Sorgula(q.DegisenIrsaliyeler, P("@sonra", sonra), P("@son", sonRef), P("@baslangic", baslangic), P("@enCok", enCok)));
        }

        public List<int> IrsaliyeRefleri(DateTime baslangic)
        {
            var l = new List<int>();
            foreach (var s in Sorgula(q.IrsaliyeRefleriSorgusu, P("@baslangic", baslangic))) l.Add(Tam(s[0]));
            return l;
        }

        List<IrsaliyeBasligi> IrsaliyeSatirlariyla(List<object[]> basliklar)
        {
            var l = new List<IrsaliyeBasligi>();
            var bul = new Dictionary<int, IrsaliyeBasligi>();
            foreach (var s in basliklar)
            {
                var b = new IrsaliyeBasligi();
                b.Ref = Tam(s[0]);
                b.Tur = Tam(s[1]);
                b.FisNo = Metin(s[2]);
                b.BelgeNo = Metin(s[3]);
                b.Tarih = Tarih(s[4]);
                b.Iptal = Tam(s[5]) != 0;
                b.AmbarNo = Tam(s[6]);
                b.CariKodu = Metin(s[7]);
                b.CariAdi = Metin(s[8]);
                b.FaturaNo = Metin(s[9]);
                b.EIrsaliye = Tam(s[10]) != 0;
                b.Degisme = TarihYa(s[11]);
                l.Add(b);
                bul[b.Ref] = b;
            }
            if (l.Count == 0) return l;
            var adlar = new List<string>();
            var p = new List<SqlParameter>();
            for (var i = 0; i < l.Count; i++)
            {
                adlar.Add("@r" + i);
                p.Add(P("@r" + i, l[i].Ref));
            }
            foreach (var s in Sorgula(string.Format(q.IrsaliyeSatirlari, string.Join(", ", adlar.ToArray())), p.ToArray()))
            {
                IrsaliyeBasligi b;
                if (!bul.TryGetValue(Tam(s[1]), out b)) continue;
                var x = new IrsaliyeSatiri();
                x.Ref = Tam(s[0]);
                x.MalzemeKodu = Metin(s[2]);
                x.MalzemeAdi = Metin(s[3]);
                x.Miktar = Ondalik(s[4]);
                x.Birim = Metin(s[5]);
                x.Fiyat = Ondalik(s[6]);
                x.DovizTuru = Tam(s[7]);
                x.DovizFiyati = Ondalik(s[8]);
                x.SiparisRef = Tam(s[9]);
                x.SiparisSatirRef = Tam(s[10]);
                x.SiparisNo = Metin(s[11]);
                b.Satirlar.Add(x);
            }
            return l;
        }

        public List<FaturaOzeti> Faturalar(int siparisRef)
        {
            var l = new List<FaturaOzeti>();
            foreach (var s in Sorgula(q.Faturalar, P("@ref", siparisRef)))
            {
                var x = new FaturaOzeti();
                x.Ref = Tam(s[0]);
                x.No = Metin(s[1]);
                x.Tur = Tam(s[2]);
                x.Iptal = Tam(s[3]) != 0;
                l.Add(x);
            }
            return l;
        }

        public FisBasligi Talep(string no)
        {
            var l = Sorgula(q.Talep, P("@no", no));
            if (l.Count == 0) return null;
            var b = new FisBasligi();
            b.Ref = Tam(l[0][0]);
            b.No = Metin(l[0][1]);
            b.Durum = Tam(l[0][2]);
            return b;
        }

        // Sonuç verilen sırayla döner; bulunmayan satır listede olmaz.
        public List<TalepSatiri> TalepSatirlari(List<int> satirRefleri)
        {
            var l = new List<TalepSatiri>();
            if (satirRefleri.Count == 0) return l;
            var adlar = new List<string>();
            var p = new List<SqlParameter>();
            for (var i = 0; i < satirRefleri.Count; i++)
            {
                adlar.Add("@r" + i);
                p.Add(P("@r" + i, satirRefleri[i]));
            }
            var bulunan = new Dictionary<int, TalepSatiri>();
            foreach (var s in Sorgula(string.Format(q.TalepSatirlari, string.Join(", ", adlar.ToArray())), p.ToArray()))
            {
                var x = new TalepSatiri();
                x.Ref = Tam(s[0]);
                x.Durum = Tam(s[1]);
                x.Miktar = Ondalik(s[2]);
                x.Karsilanan = Ondalik(s[3]);
                bulunan[x.Ref] = x;
            }
            foreach (var r in satirRefleri)
            {
                TalepSatiri x;
                if (bulunan.TryGetValue(r, out x)) l.Add(x);
            }
            return l;
        }

        static Karsilama KarsilamaSatiri(object[] s)
        {
            var k = new Karsilama();
            k.Ref = Tam(s[0]);
            k.SiparisSatirRef = Tam(s[1]);
            k.TalepSatirRef = Tam(s[2]);
            k.Miktar = Ondalik(s[3]);
            return k;
        }

        public List<Karsilama> Karsilamalar(int siparisRef)
        {
            var l = new List<Karsilama>();
            foreach (var s in Sorgula(q.Karsilamalar, P("@ref", siparisRef))) l.Add(KarsilamaSatiri(s));
            return l;
        }

        public Karsilama KarsilamaBul(int talepSatirRef, int siparisSatirRef)
        {
            var l = Sorgula(q.KarsilamaBul, P("@talep", talepSatirRef), P("@siparis", siparisSatirRef));
            return l.Count == 0 ? null : KarsilamaSatiri(l[0]);
        }

        public string SatisMusterisiKodu(string cariKod)
        {
            var l = Sorgula(q.SatisMusterisi, P("@kod", cariKod), P("@firma", firma));
            return l.Count == 0 ? null : Metin(l[0][0]);
        }

        public List<string> CrmCarileri()
        {
            var l = new List<string>();
            foreach (var s in Sorgula(q.CrmCarileri, P("@firma", firma)))
            {
                var k = Metin(s[0]);
                if (k != null) l.Add(k);
            }
            return l;
        }

        public SatisMusterileri SatisMusterileri(string cariKod)
        {
            var m = new SatisMusterileri();
            foreach (var s in Sorgula(q.SatisMusterileri, P("@kod", cariKod), P("@firma", firma)))
            {
                var k = Metin(s[0]);
                if (k != null) m.Kodlar.Add(k);
                m.Sayi = Tam(s[1]);
            }
            return m;
        }

        static FisBasligi TeklifBasligi(List<object[]> l)
        {
            if (l.Count == 0) return null;
            var s = l[0];
            var b = new FisBasligi();
            b.Ref = Tam(s[0]);
            b.No = Metin(s[1]);
            b.Durum = Tam(s[2]);
            b.CariKod = Metin(s[3]);
            b.NetToplam = Ondalik(s[4]);
            b.DovizTuru = Tam(s[5]);
            b.Kur = Ondalik(s[6]);
            b.Iptal = Tam(s[7]) != 0;
            b.Proje = s.Length > 8 ? Metin(s[8]) : null;
            return b;
        }

        public FisBasligi Teklif(string no) { return TeklifBasligi(Sorgula(q.TeklifSorgusu(false), P("@no", no))); }
        public FisBasligi TeklifRefIle(int kayit) { return TeklifBasligi(Sorgula(q.TeklifSorgusu(true), P("@ref", kayit))); }

        public List<TeklifSatiri> TeklifSatirlari(int teklifRef)
        {
            var l = new List<TeklifSatiri>();
            foreach (var s in Sorgula(q.TeklifSatirlari, P("@ref", teklifRef)))
            {
                var x = new TeklifSatiri();
                x.Ref = Tam(s[0]);
                x.SatirTuru = Tam(s[1]);
                x.Kod = Metin(s[2]);
                x.Miktar = Ondalik(s[3]);
                x.Fiyat = Ondalik(s[4]);
                x.Kdv = Ondalik(s[5]);
                x.Iskonto = Ondalik(s[6]);
                x.Birim = Metin(s[7]);
                x.SipariseDonen = Ondalik(s[8]);
                x.DovizTuru = Tam(s[9]);
                x.DovizFiyati = Ondalik(s[10]);
                x.Iptal = Tam(s[11]) != 0;
                l.Add(x);
            }
            return l;
        }

        public FisBasligi MalzemeFisi(string no, int trcode)
        {
            var l = Sorgula(q.MalzemeFisi, P("@no", no), P("@tr", trcode));
            if (l.Count == 0) return null;
            var b = new FisBasligi();
            b.Ref = Tam(l[0][0]);
            b.No = Metin(l[0][1]);
            return b;
        }

        public List<FisSatiri> MalzemeFisiSatirlari(int fisRef)
        {
            var l = new List<FisSatiri>();
            foreach (var s in Sorgula(q.MalzemeFisiSatirlari, P("@ref", fisRef)))
            {
                var x = new FisSatiri();
                x.Ref = Tam(s[0]);
                x.SatirTuru = Tam(s[1]);
                x.Kod = Metin(s[2]);
                x.Miktar = Ondalik(s[3]);
                l.Add(x);
            }
            return l;
        }
    }
}
