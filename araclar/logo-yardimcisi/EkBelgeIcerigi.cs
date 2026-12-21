using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text.RegularExpressions;

namespace LogoYardimcisi
{
    // 4172-6: belgenin başlığı ve satırları, kayıt numarasıyla; yalnız okur. Tür sabit listedir ve her türün TRCODE'u sorguda sabittir:
    // irsaliye numarasıyla malzeme fişi, fatura numarasıyla başka fiş okunmaz.
    public sealed class BelgeIcerigi
    {
        public string Tur, No, BelgeNo, CariKod, CariAd, OdemePlani, ProjeKod;
        // 4540 (1): yalnız talepte; fişi açan Logo kullanıcısının adı (sistem_veritabani yazılı değilse null).
        public string Olusturan;
        public int Ref, Trcode, Durum, DovizTuru;
        public DateTime? Tarih;
        public bool Iptal;
        public decimal? Kur, Brut, Iskonto, Kdv, Net;
        public List<BelgeIcerikSatiri> Satirlar = new List<BelgeIcerikSatiri>();
        // 4667: talepte satır türü (LINETYPE) okundu; okunamadıysa (eski sorgu) satır türü bilinmez.
        public bool TurOkundu;
    }

    public sealed class BelgeIcerikSatiri
    {
        public int Ref;
        // Talepte tür okunamadıysa null.
        public int? SatirTuru;
        public int? Durum;
        public string Kod, Ad, Birim, SiparisNo;
        // 4552: yalnız talep satırında; satırın açıklaması (DEMANDLINE.LINEEXP). Sütun yoksa null.
        public string Aciklama;
        public decimal Miktar;
        public decimal? Fiyat, Tutar, Kdv, Karsilanan;
        // 4464: yalnız sipariş ve teklif satırında; PRPRICE belge dövizinde, PRICE TL.
        public decimal? DovizFiyati, SatirKuru;
        public int? DovizTuru;
    }

    public interface IBelgeIcerigiOkuma
    {
        // Türün tablosunda ve TRCODE'larında kayıt yoksa null.
        BelgeIcerigi BelgeIcerigiOku(string tur, int kayit);
    }

    public sealed partial class Islemler
    {
        public static readonly string[] IcerikTurleri = { "talep", "irsaliye", "fatura", "satis-siparisi", "satin-alma-siparisi", "teklif" };
        static readonly Regex BelgeIcerikYolu = new Regex("^/api/Document/([a-z-]+)/([0-9]+)$");

        partial void BelgeIcerigiYollari()
        {
            EkYol(BelgeIcerikYolunu);
        }

        Cevap BelgeIcerikYolunu(string yontem, string yol, Dictionary<string, string> sorgu, string govde)
        {
            if (yontem != "GET") return null;
            var m = BelgeIcerikYolu.Match(yol);
            if (!m.Success) return null;
            var tur = m.Groups[1].Value;
            if (Array.IndexOf(IcerikTurleri, tur) < 0) throw new GecersizIstek("Tür şunlardan biri olmalı: " + string.Join(", ", IcerikTurleri) + ".");
            int kayit;
            if (!int.TryParse(m.Groups[2].Value, NumberStyles.None, CultureInfo.InvariantCulture, out kayit) || kayit <= 0) throw new GecersizIstek("Kayıt numarası geçersiz.");
            var t = oku as IBelgeIcerigiOkuma;
            if (t == null) throw new InvalidOperationException("Belge içeriği okuması bu okuyucuda yok.");
            var b = t.BelgeIcerigiOku(tur, kayit);
            if (b == null) return Cevap.Hata(404, "Document not found");
            var o = new Dictionary<string, object>();
            o["type"] = b.Tur;
            o["logicalRef"] = b.Ref;
            o["number"] = b.No;
            o["docNumber"] = b.BelgeNo;
            o["date"] = TarihMetni(b.Tarih);
            o["trCode"] = b.Trcode;
            o["status"] = b.Durum;
            o["cancelled"] = b.Iptal;
            o["arpCode"] = b.CariKod;
            o["arpName"] = b.CariAd;
            o["paymentPlanCode"] = b.OdemePlani;
            o["projectCode"] = b.ProjeKod;
            if (b.Tur == "talep") o["createdBy"] = b.Olusturan;
            if (b.Tur == "talep") o["lineTypeKnown"] = b.TurOkundu;
            o["currencyType"] = b.DovizTuru;
            o["rate"] = b.Kur;
            o["grossTotal"] = b.Brut;
            o["totalDiscounts"] = b.Iskonto;
            o["totalVat"] = b.Kdv;
            o["netTotal"] = b.Net;
            var l = new List<object>();
            foreach (var x in b.Satirlar)
            {
                var r = new Dictionary<string, object>();
                r["logicalRef"] = x.Ref;
                r["lineType"] = x.SatirTuru;
                r["code"] = x.Kod;
                r["name"] = x.Ad;
                r["amount"] = x.Miktar;
                r["unitCode"] = x.Birim;
                r["price"] = x.Fiyat;
                r["currencyPrice"] = x.DovizFiyati;
                r["currencyType"] = x.DovizTuru;
                r["lineRate"] = x.SatirKuru;
                r["total"] = x.Tutar;
                r["vatRate"] = x.Kdv;
                r["meetAmount"] = x.Karsilanan;
                r["status"] = x.Durum;
                r["orderNo"] = x.SiparisNo;
                if (b.Tur == "talep") r["description"] = x.Aciklama;
                l.Add(r);
            }
            o["lines"] = l;
            return new Cevap(200, o);
        }
    }

    public sealed partial class Sorgular
    {
        // 4540 (1): Logo sistem veritabanı (Ayar.SistemVeritabani); null ise talep başlığı kullanıcı adını okumaz. Alan değil özellik: Hepsi() yalnız sorgu alanlarını sayar.
        public string SistemVeritabani { get; set; }

        public static readonly string[] BelgeIcerigiDogrulanmadi =
        {
            "LG_<f>_<d>_DEMANDLINE.LINEEXP: talep satırı açıklaması (4552; gerçek Logo'da ölçülmedi; sütun yoksa açıklamasız okunur)",
            "<sistem>.dbo.L_CAPIUSER (NR, NAME) ve LG_<f>_<d>_DEMANDFICHE.CAPIBLOCK_CREATEDBY: talebi açan kullanıcı (4540; gerçek Logo'da ölçülmedi)",
            "LG_<f>_<d>_STFICHE ve INVOICE: GROSSTOTAL, TOTALDISCOUNTS, TOTALVAT, TRRATE, PAYDEFREF, PROJECTREF (EkoTigerAPI'de var, bu yardımcıda ölçülmedi; 4172-6)",
            "LG_<f>_<d>_STLINE.TOTAL, VAT; LG_<f>_PAYPLANS.CODE (4172-6)",
            "LG_<f>_<d>_ORFICHE ve LG_<f>_PURCHOFFER: DOCODE, PAYDEFREF, PROJECTREF, GROSSTOTAL, TOTALDISCOUNTS, TOTALVAT; ORFLINE.TOTAL, VAT, SHIPPEDAMOUNT; PURCHOFFERLN.TOTAL, VAT (4172-6 madde 2)",
            "LG_<f>_<d>_ORFLINE ve LG_<f>_PURCHOFFERLN: PRPRICE, PRCURR, TRRATE (EkoTigerAPI siparişte PRPRICE/PRCURR, teklifte TRRATE okur; 4464)",
        };

        const string BelgeBasligi = "{0}.LOGICALREF, {0}.FICHENO, {0}.DOCODE, {0}.DATE_, {0}.TRCODE, {0}.STATUS, {0}.CANCELLED, C.CODE, C.DEFINITION_, PP.CODE, PR.CODE, {0}.TRCURR, {0}.TRRATE,"
            + " {0}.GROSSTOTAL, {0}.TOTALDISCOUNTS, {0}.TOTALVAT, {0}.NETTOTAL";

        string BelgeBirlesimi(string tablo, string kisa)
        {
            return " FROM " + tablo + " " + kisa + " LEFT JOIN " + FirmaTablosu("CLCARD") + " C ON C.LOGICALREF = " + kisa + ".CLIENTREF LEFT JOIN " + FirmaTablosu("PAYPLANS")
                + " PP ON PP.LOGICALREF = " + kisa + ".PAYDEFREF LEFT JOIN " + FirmaTablosu("PROJECT") + " PR ON PR.LOGICALREF = " + kisa + ".PROJECTREF";
        }

        string StSatirlari(string kosul)
        {
            return "SELECT L.LOGICALREF, L.LINETYPE, CASE WHEN L.LINETYPE = 4 THEN S.CODE ELSE I.CODE END, CASE WHEN L.LINETYPE = 4 THEN S.DEFINITION_ ELSE I.NAME END,"
                + " L.AMOUNT, U.CODE, L.PRICE, L.TOTAL, L.VAT, NULL, NULL, O.FICHENO, NULL, NULL, NULL FROM " + DonemTablosu("STLINE") + " L LEFT JOIN " + FirmaTablosu("ITEMS")
                + " I ON I.LOGICALREF = L.STOCKREF LEFT JOIN " + FirmaTablosu("SRVCARD") + " S ON S.LOGICALREF = L.STOCKREF LEFT JOIN " + FirmaTablosu("UNITSETL")
                + " U ON U.LOGICALREF = L.UOMREF LEFT JOIN " + DonemTablosu("ORFICHE") + " O ON O.LOGICALREF = L.ORDFICHEREF WHERE " + kosul + " ORDER BY L.LOGICALREF";
        }

        public string BelgeTalepBasligi
        {
            get
            {
                // 4540 (1): 18. sütun fişi açan kullanıcının adı; sistem veritabanı ayarda yoksa NULL (sorgu başka veritabanına dokunmaz).
                var kullanici = SistemVeritabani == null ? "NULL" : "U.NAME";
                var kullaniciBirlesimi = SistemVeritabani == null ? "" : " LEFT JOIN [" + SistemVeritabani + "].dbo.L_CAPIUSER U ON U.NR = H.CAPIBLOCK_CREATEDBY";
                return "SELECT H.LOGICALREF, H.FICHENO, H.DOCODE, H.DATE_, NULL, H.STATUS, 0, NULL, NULL, NULL, PR.CODE, NULL, NULL, NULL, NULL, NULL, NULL, " + kullanici + " FROM "
                    + DonemTablosu("DEMANDFICHE") + " H LEFT JOIN " + FirmaTablosu("PROJECT") + " PR ON PR.LOGICALREF = H.PROJECTREF" + kullaniciBirlesimi + " WHERE H.LOGICALREF = @ref";
            }
        }
        // 4552: talep satırı açıklaması 16. sütundur. LINEEXP sütunu gerçek Logo'da ölçülmedi: SQL "geçersiz sütun" (207) verirse
        // okuma açıklamasız sorguyla tekrarlanır, talep içeriği açıklama yüzünden düşmez.
        public string BelgeTalepSatirlari { get { return TalepSatirSorgusu("L.LINEEXP"); } }
        public string BelgeTalepSatirlariAciklamasiz { get { return TalepSatirSorgusu("NULL"); } }
        // 4667: satır türüyle (LINETYPE): malzeme (0 ya da boş) ITEMS, hizmet (4) SRVCARD; başka türde kod ve ad boş (malzeme tahmin edilmez).
        public string BelgeTalepSatirlariTurlu { get { return TalepSatirSorgusuTurlu("L.LINEEXP"); } }
        public string BelgeTalepSatirlariTurluAciklamasiz { get { return TalepSatirSorgusuTurlu("NULL"); } }
        // Sütun yoksa (207) sıradaki denenir: türlü açıklamalı, türlü açıklamasız, türsüz açıklamalı, türsüz açıklamasız.
        public string[] BelgeTalepSatirSiralari
        {
            get { return new[] { BelgeTalepSatirlariTurlu, BelgeTalepSatirlariTurluAciklamasiz, BelgeTalepSatirlari, BelgeTalepSatirlariAciklamasiz }; }
        }
        string TalepSatirSorgusu(string aciklama)
        {
            return "SELECT L.LOGICALREF, NULL, I.CODE, I.NAME, L.AMOUNT, NULL, NULL, NULL, NULL, L.MEETAMNT, L.STATUS, NULL, NULL, NULL, NULL, " + aciklama + " FROM " + DonemTablosu("DEMANDLINE")
                + " L LEFT JOIN " + FirmaTablosu("ITEMS") + " I ON I.LOGICALREF = L.ITEMREF WHERE L.DEMANDFICHEREF = @ref ORDER BY L.LOGICALREF";
        }
        string TalepSatirSorgusuTurlu(string aciklama)
        {
            const string malzeme = "(L.LINETYPE = 0 OR L.LINETYPE IS NULL)";
            return "SELECT L.LOGICALREF, L.LINETYPE, CASE WHEN L.LINETYPE = 4 THEN S.CODE ELSE I.CODE END, CASE WHEN L.LINETYPE = 4 THEN S.DEFINITION_ ELSE I.NAME END,"
                + " L.AMOUNT, NULL, NULL, NULL, NULL, L.MEETAMNT, L.STATUS, NULL, NULL, NULL, NULL, " + aciklama + " FROM " + DonemTablosu("DEMANDLINE")
                + " L LEFT JOIN " + FirmaTablosu("ITEMS") + " I ON I.LOGICALREF = L.ITEMREF AND " + malzeme + " LEFT JOIN " + FirmaTablosu("SRVCARD")
                + " S ON S.LOGICALREF = L.ITEMREF AND L.LINETYPE = 4 WHERE L.DEMANDFICHEREF = @ref ORDER BY L.LOGICALREF";
        }
        public string BelgeIrsaliyeBasligi
        {
            get { return "SELECT " + string.Format(CultureInfo.InvariantCulture, BelgeBasligi, "F") + BelgeBirlesimi(DonemTablosu("STFICHE"), "F") + " WHERE F.LOGICALREF = @ref AND F.TRCODE IN (" + IrsaliyeTurleri + ")"; }
        }
        public string BelgeIrsaliyeSatirlari { get { return StSatirlari("L.STFICHEREF = @ref"); } }
        public string BelgeFaturaBasligi
        {
            get
            {
                return "SELECT " + string.Format(CultureInfo.InvariantCulture, BelgeBasligi, "V") + BelgeBirlesimi(DonemTablosu("INVOICE"), "V") + " WHERE V.LOGICALREF = @ref AND V.TRCODE IN ("
                    + string.Join(", ", new List<string>(FaturaTurKodlari.Values).ToArray()) + ")";
            }
        }
        public string BelgeFaturaSatirlari { get { return StSatirlari("L.INVOICEREF = @ref"); } }

        // Sipariş satırında karşılanan sevk edilen miktardır; teklif satırında yoktur.
        string IcerikSiparisSatirlari(string tablo, string karsilanan)
        {
            return "SELECT L.LOGICALREF, L.LINETYPE, CASE WHEN L.LINETYPE = 4 THEN S.CODE ELSE I.CODE END, CASE WHEN L.LINETYPE = 4 THEN S.DEFINITION_ ELSE I.NAME END,"
                + " L.AMOUNT, U.CODE, L.PRICE, L.TOTAL, L.VAT, " + karsilanan + ", NULL, NULL, L.PRPRICE, L.PRCURR, L.TRRATE FROM " + tablo + " L LEFT JOIN " + FirmaTablosu("ITEMS")
                + " I ON I.LOGICALREF = L.STOCKREF LEFT JOIN " + FirmaTablosu("SRVCARD") + " S ON S.LOGICALREF = L.STOCKREF LEFT JOIN " + FirmaTablosu("UNITSETL")
                + " U ON U.LOGICALREF = L.UOMREF WHERE L.ORDFICHEREF = @ref ORDER BY L.LOGICALREF";
        }
        string SiparisBasligi(int trcode)
        {
            return "SELECT " + string.Format(CultureInfo.InvariantCulture, BelgeBasligi, "O") + BelgeBirlesimi(DonemTablosu("ORFICHE"), "O") + " WHERE O.LOGICALREF = @ref AND O.TRCODE = "
                + trcode.ToString(CultureInfo.InvariantCulture);
        }
        public string BelgeSatisSiparisiBasligi { get { return SiparisBasligi(1); } }
        public string BelgeSatinAlmaSiparisiBasligi { get { return SiparisBasligi(2); } }
        public string BelgeSiparisSatirlari { get { return IcerikSiparisSatirlari(DonemTablosu("ORFLINE"), "L.SHIPPEDAMOUNT"); } }
        public string BelgeTeklifBasligi
        {
            get { return "SELECT " + string.Format(CultureInfo.InvariantCulture, BelgeBasligi, "O") + BelgeBirlesimi(FirmaTablosu("PURCHOFFER"), "O") + " WHERE O.LOGICALREF = @ref AND O.TRCODE = 1"; }
        }
        public string BelgeTeklifSatirlari { get { return IcerikSiparisSatirlari(FirmaTablosu("PURCHOFFERLN"), "NULL"); } }

        public IEnumerable<string> BelgeIcerigiSorgulari()
        {
            yield return BelgeSatisSiparisiBasligi;
            yield return BelgeSatinAlmaSiparisiBasligi;
            yield return BelgeSiparisSatirlari;
            yield return BelgeTeklifBasligi;
            yield return BelgeTeklifSatirlari;
            yield return BelgeTalepBasligi;
            yield return BelgeTalepSatirlari;
            yield return BelgeTalepSatirlariAciklamasiz;
            yield return BelgeTalepSatirlariTurlu;
            yield return BelgeTalepSatirlariTurluAciklamasiz;
            yield return BelgeIrsaliyeBasligi;
            yield return BelgeIrsaliyeSatirlari;
            yield return BelgeFaturaBasligi;
            yield return BelgeFaturaSatirlari;
        }
    }

    public sealed partial class SqlOkuma : IBelgeIcerigiOkuma
    {
        static decimal? OndalikYa(object o) { return o == null ? (decimal?)null : Ondalik(o); }

        public BelgeIcerigi BelgeIcerigiOku(string tur, int kayit)
        {
            string baslik, satir;
            if (tur == "talep") { baslik = q.BelgeTalepBasligi; satir = q.BelgeTalepSatirlari; }
            else if (tur == "irsaliye") { baslik = q.BelgeIrsaliyeBasligi; satir = q.BelgeIrsaliyeSatirlari; }
            else if (tur == "fatura") { baslik = q.BelgeFaturaBasligi; satir = q.BelgeFaturaSatirlari; }
            else if (tur == "satis-siparisi") { baslik = q.BelgeSatisSiparisiBasligi; satir = q.BelgeSiparisSatirlari; }
            else if (tur == "satin-alma-siparisi") { baslik = q.BelgeSatinAlmaSiparisiBasligi; satir = q.BelgeSiparisSatirlari; }
            else if (tur == "teklif") { baslik = q.BelgeTeklifBasligi; satir = q.BelgeTeklifSatirlari; }
            else throw new ArgumentException("Bilinmeyen içerik türü: " + tur);
            var l = Sorgula(baslik, P("@ref", kayit));
            if (l.Count == 0) return null;
            var h = l[0];
            var b = new BelgeIcerigi();
            b.Tur = tur;
            b.Ref = Tam(h[0]);
            b.No = Metin(h[1]);
            b.BelgeNo = Metin(h[2]);
            b.Tarih = TarihYa(h[3]);
            b.Trcode = Tam(h[4]);
            b.Durum = Tam(h[5]);
            b.Iptal = Tam(h[6]) != 0;
            b.CariKod = Metin(h[7]);
            b.CariAd = Metin(h[8]);
            b.OdemePlani = Metin(h[9]);
            b.ProjeKod = Metin(h[10]);
            b.DovizTuru = Tam(h[11]);
            b.Kur = OndalikYa(h[12]);
            b.Brut = OndalikYa(h[13]);
            b.Iskonto = OndalikYa(h[14]);
            b.Kdv = OndalikYa(h[15]);
            b.Net = OndalikYa(h[16]);
            if (h.Length > 17) b.Olusturan = Metin(h[17]);
            List<object[]> satirlar = null;
            if (tur != "talep") satirlar = Sorgula(satir, P("@ref", kayit));
            else
            {
                var siralar = q.BelgeTalepSatirSiralari;
                for (var i = 0; satirlar == null; i++)
                {
                    try
                    {
                        satirlar = Sorgula(siralar[i], P("@ref", kayit));
                        b.TurOkundu = i < 2;
                    }
                    catch (System.Data.SqlClient.SqlException sqlHata)
                    {
                        if (sqlHata.Number != 207 || i == siralar.Length - 1) throw;
                    }
                }
            }
            foreach (var s in satirlar)
            {
                var x = new BelgeIcerikSatiri();
                x.Ref = Tam(s[0]);
                x.SatirTuru = s[1] == null ? (int?)null : Tam(s[1]);
                x.Kod = Metin(s[2]);
                x.Ad = Metin(s[3]);
                x.Miktar = Ondalik(s[4]);
                x.Birim = Metin(s[5]);
                x.Fiyat = OndalikYa(s[6]);
                x.Tutar = OndalikYa(s[7]);
                x.Kdv = OndalikYa(s[8]);
                x.Karsilanan = OndalikYa(s[9]);
                x.Durum = s[10] == null ? (int?)null : Tam(s[10]);
                x.SiparisNo = Metin(s[11]);
                x.DovizFiyati = OndalikYa(s[12]);
                x.DovizTuru = s[13] == null ? (int?)null : Tam(s[13]);
                x.SatirKuru = OndalikYa(s[14]);
                if (s.Length > 15) x.Aciklama = Metin(s[15]);
                b.Satirlar.Add(x);
            }
            return b;
        }
    }
}
