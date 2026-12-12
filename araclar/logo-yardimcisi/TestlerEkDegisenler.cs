using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;

namespace LogoYardimcisi
{
    // 4419 S5: değişen belgeler (talep, satın alma siparişi, satış siparişi, satış teklifi) ve satış teklifi listesi. Saat Isl()'de sabittir.
    public static partial class Testler
    {
        static readonly Dictionary<string, string> DegisenYolTurleri = new Dictionary<string, string>
        {
            { "/api/DemandFiche/changed", "satin-alma-talebi" },
            { "/api/PurchaseOrder/changed", "satin-alma-siparisi" },
            { "/api/SalesOrder/changed", "satis-siparisi" },
            { "/api/SalesOffer/changed", "satis-teklifi" },
        };

        static DegisenBelgeBasligi Belge(int kayit, string tarih, string degisme)
        {
            return new DegisenBelgeBasligi
            {
                Ref = kayit, No = "ORN-" + kayit, Tarih = DateTime.ParseExact(tarih, "yyyy-MM-dd", CultureInfo.InvariantCulture), CariKodu = Satici, CariAdi = "ORN Cari",
                DovizTuru = 0, Net = 100m, Durum = 4,
                Degisme = degisme == null ? (DateTime?)null : DateTime.ParseExact(degisme, "yyyy-MM-ddTHH:mm:ss.fff", CultureInfo.InvariantCulture),
            };
        }

        static string Dilimli(int ay, int gun, int saat, int ms)
        {
            return new DateTimeOffset(new DateTime(2026, ay, gun, saat, 0, 0, ms, DateTimeKind.Local)).ToString("yyyy-MM-ddTHH:mm:ss.fffzzz", CultureInfo.InvariantCulture);
        }

        static Dictionary<string, object> DegisenZarfi(SahteLogo s, string yol, string after, string since, string from = "2026-09-01")
        {
            var q = new Dictionary<string, string> { { "after", after }, { "since", since }, { "from", from } };
            return Z(C(s, "GET", yol, null, q));
        }

        static void T_4419_S5_degisenler_her_turde_zaman_ve_kayitla_sirali_yalniz_o_tur()
        {
            foreach (var y in DegisenYolTurleri)
            {
                var s = Logo();
                var iptal = Belge(30, "2026-10-03", "2026-11-02T09:00:00.497");
                iptal.Iptal = true;
                s.BelgeBasliklari[y.Value] = new List<DegisenBelgeBasligi> {
                    Belge(10, "2026-10-01", "2026-11-01T08:00:00.000"), Belge(20, "2026-10-02", "2026-11-02T09:00:00.497"), iptal,
                    Belge(40, "2026-10-04", null), Belge(50, "2025-01-01", "2026-11-03T09:00:00.000"),
                };
                foreach (var baska in DegisenYolTurleri.Values.Where(t => t != y.Value))
                    s.BelgeBasliklari[baska] = new List<DegisenBelgeBasligi> { Belge(99, "2026-10-01", "2026-11-05T09:00:00.000") };
                var z = DegisenZarfi(s, y.Key, Dilimli(11, 1, 12, 0), "0");
                Esit(1, z["firm"], y.Key + " firma");
                Esit(1, z["period"], y.Key + " dönem");
                var l = (object[])z["data"];
                Esit(2, l.Length, y.Key + ": önce değişen, değişmeyen, from'dan eski ve başka tür gelmez");
                Esit(20, D(l[0])["logicalRef"], y.Key + " (değişme zamanı, kayıt) sırası");
                Esit(30, D(l[1])["logicalRef"], y.Key + " eşit zamanda kayıt sırası");
                Esit(true, D(l[1])["cancelled"], y.Key + " iptal edilen belge de gelir");
                Esit(Dilimli(11, 2, 9, 497), D(l[0])["modifiedAt"], y.Key + " dilimli ISO, milisaniyeyle");
                Esit(null, z["next"], y.Key + " son sayfa");
                Esit(y.Value, s.DegisenTurIstekleri.Single(), y.Key + " tür okumaya iletildi");
            }
        }

        static void T_4419_S5_degisenlerde_imlec_esit_zamanda_sonraki_kayittan_utc_de_ayni_an()
        {
            var s = Logo();
            s.BelgeBasliklari["satis-siparisi"] = new List<DegisenBelgeBasligi> {
                Belge(20, "2026-10-02", "2026-11-02T09:00:00.497"), Belge(30, "2026-10-03", "2026-11-02T09:00:00.497"), Belge(5, "2026-10-03", "2026-11-02T09:00:00.498"),
            };
            var esit = Dilimli(11, 2, 9, 497);
            var l = (object[])DegisenZarfi(s, "/api/SalesOrder/changed", esit, "20")["data"];
            Esit(2, l.Length, "eşit zamanda yalnız since'tan büyük kayıt, sonra daha geç değişen");
            Esit(30, D(l[0])["logicalRef"], "eşitte sonraki kayıt");
            Esit(5, D(l[1])["logicalRef"], "küçük kayıt no'lu ama sonra değişen kaçmaz (Risk k3)");
            var utc = new DateTimeOffset(new DateTime(2026, 11, 2, 9, 0, 0, 497, DateTimeKind.Local)).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ss.fffZ", CultureInfo.InvariantCulture);
            Esit(2, ((object[])DegisenZarfi(s, "/api/SalesOrder/changed", utc, "20")["data"]).Length, "UTC zaman da aynı ana çevrilir");
        }

        static void T_4419_S5_degisenler_sayfa_dolunca_next_son_satirin_kaydi()
        {
            var s = Logo();
            var l = new List<DegisenBelgeBasligi>();
            for (var i = 0; i < Islemler.DegisenSayfasi + 3; i++) l.Add(Belge(1000 - i, "2026-10-01", "2026-11-01T08:00:00.000"));
            s.BelgeBasliklari["satin-alma-siparisi"] = l;
            var z = DegisenZarfi(s, "/api/PurchaseOrder/changed", Dilimli(10, 1, 8, 0), "0");
            var d = (object[])z["data"];
            Esit(Islemler.DegisenSayfasi, d.Length, "sayfa en çok " + Islemler.DegisenSayfasi);
            Esit(D(d[d.Length - 1])["logicalRef"], z["next"], "next son satırın kaydı");
            var son = D(d[d.Length - 1]);
            var z2 = DegisenZarfi(s, "/api/PurchaseOrder/changed", (string)son["modifiedAt"], Convert.ToString(son["logicalRef"], CultureInfo.InvariantCulture));
            Esit(3, ((object[])z2["data"]).Length, "son satırın (modifiedAt, logicalRef) imleciyle kalanlar");
            Esit(null, z2["next"], "son sayfa");
        }

        static void T_4419_S5_degisenlerde_talep_carisiz_alanlar_null_durum_ham()
        {
            var s = Logo();
            var t = Belge(10, "2026-10-01", "2026-11-01T08:00:00.000");
            t.CariKodu = null; t.CariAdi = null; t.DovizTuru = null; t.Net = null; t.Durum = 1;
            s.BelgeBasliklari["satin-alma-talebi"] = new List<DegisenBelgeBasligi> { t };
            var o = D(((object[])DegisenZarfi(s, "/api/DemandFiche/changed", Dilimli(10, 1, 8, 0), "0")["data"])[0]);
            Esit(null, o["arpCode"], "talepte cari yok");
            Esit(null, o["arpName"], "cari adı yok");
            Esit(null, o["currencyType"], "para yok");
            Esit(null, o["netAmount"], "net yok");
            Esit(1, o["status"], "Logo durum kodu çevrilmez");
            Esit("ORN-10", o["number"], "fiş no");
            Esit("2026-10-01", o["date"], "tarih");
            var a = Belge(11, "2026-10-01", "2026-11-01T08:00:00.000");
            s.BelgeBasliklari["satin-alma-siparisi"] = new List<DegisenBelgeBasligi> { a };
            var p = D(((object[])DegisenZarfi(s, "/api/PurchaseOrder/changed", Dilimli(10, 1, 8, 0), "0")["data"])[0]);
            Esit(4, p["status"], "alış siparişinde ham STATUS (4 sevk edilebilir)");
            Esit(Satici, p["arpCode"], "cari");
            Esit("ORN Cari", p["arpName"], "cari adı");
            Esit(0, p["currencyType"], "para türü");
            Esit(100m, Para(p["netAmount"]), "net");
        }

        static void T_4419_S5_degisenlerde_gecersiz_istek_400_yalniz_get()
        {
            var s = Logo();
            foreach (var y in DegisenYolTurleri.Keys)
            {
                Esit(400, C(s, "GET", y, null, new Dictionary<string, string> { { "from", "2026-09-01" } }).Durum, y + " after zorunlu");
                Esit(400, C(s, "GET", y, null, new Dictionary<string, string> { { "after", "dün" }, { "from", "2026-09-01" } }).Durum, y + " zaman biçimi");
                Esit(400, C(s, "GET", y, null, new Dictionary<string, string> { { "after", "2026-11-01" }, { "from", "2026-09-01" } }).Durum, y + " yalnız gün yetmez");
                Esit(400, C(s, "GET", y, null, new Dictionary<string, string> { { "after", Dilimli(11, 1, 8, 0) } }).Durum, y + " from zorunlu");
                Esit(400, C(s, "GET", y, null, new Dictionary<string, string> { { "after", Dilimli(11, 1, 8, 0) }, { "from", "2026-09-01" }, { "since", "x" } }).Durum, y + " since");
                Esit(404, C(s, "POST", y, null, new Dictionary<string, string> { { "after", Dilimli(11, 1, 8, 0) }, { "from", "2026-09-01" } }).Durum, y + " yalnız GET");
            }
            Esit(404, C(s, "GET", "/api/Invoice2/changed", null, new Dictionary<string, string> { { "after", Dilimli(11, 1, 8, 0) }, { "from", "2026-09-01" } }).Durum, "bilinmeyen yol");
        }

        static void T_4419_S5_satis_teklifi_listesi_kayit_imleciyle_sayfali()
        {
            var s = Logo();
            var l = new List<DegisenBelgeBasligi> { Belge(5, "2025-01-01", null) };
            for (var i = 0; i < Islemler.DegisenSayfasi + 2; i++) l.Add(Belge(100 + i, "2026-10-01", i == 0 ? "2026-11-01T08:00:00.000" : null));
            s.BelgeBasliklari["satis-teklifi"] = l;
            s.BelgeBasliklari["satis-siparisi"] = new List<DegisenBelgeBasligi> { Belge(50, "2026-10-01", null) };
            var q = new Dictionary<string, string> { { "since", "0" }, { "from", "2026-09-01" } };
            var z = Z(C(s, "GET", "/api/SalesOffer/list", null, q));
            Esit(1, z["firm"], "firma");
            var d = (object[])z["data"];
            Esit(Islemler.DegisenSayfasi, d.Length, "sayfa");
            Esit(100, D(d[0])["logicalRef"], "kayıt sırası; from'dan eski ve başka tür gelmez");
            Esit(Dilimli(11, 1, 8, 0), D(d[0])["modifiedAt"], "değişme zamanı da gelir");
            Esit(null, D(d[1])["modifiedAt"], "değişmemiş teklifte null");
            Esit(D(d[d.Length - 1])["logicalRef"], z["next"], "next");
            q["since"] = Convert.ToString(z["next"], CultureInfo.InvariantCulture);
            var z2 = Z(C(s, "GET", "/api/SalesOffer/list", null, q));
            Esit(2, ((object[])z2["data"]).Length, "next'ten sonrası");
            Esit(null, z2["next"], "son sayfa");
            Esit(400, C(s, "GET", "/api/SalesOffer/list", null, new Dictionary<string, string> { { "since", "0" } }).Durum, "from zorunlu");
            Esit(404, C(s, "POST", "/api/SalesOffer/list", null, q).Durum, "yalnız GET");
        }

        static void T_4419_S5_sorgular_yalniz_select_parametreli_tur_kodlari_sabit()
        {
            var q = new Sorgular(7, 3);
            foreach (var m in q.DegisenSorgulari())
            {
                Sorgular.YalnizOkuma(m);
                Icerir(m, "TOP (@enCok)");
                Icerir(m, "H.DATE_ >= @baslangic");
                Icermez(m, "@tr");
            }
            foreach (var t in Sorgular.DegisenTurleri)
                Icerir(q.DegisenBelgeler(t), "(H.CAPIBLOCK_MODIFIEDDATE > @sonra OR (H.CAPIBLOCK_MODIFIEDDATE = @sonra AND H.LOGICALREF > @son)) ORDER BY H.CAPIBLOCK_MODIFIEDDATE, H.LOGICALREF");
            Icerir(q.DegisenBelgeler("satin-alma-talebi"), "FROM LG_007_03_DEMANDFICHE H WHERE");
            Icerir(q.DegisenBelgeler("satin-alma-siparisi"), "FROM LG_007_03_ORFICHE H LEFT JOIN LG_007_CLCARD C ON C.LOGICALREF = H.CLIENTREF WHERE H.TRCODE = 2 AND");
            Icerir(q.DegisenBelgeler("satis-siparisi"), "FROM LG_007_03_ORFICHE H LEFT JOIN LG_007_CLCARD C ON C.LOGICALREF = H.CLIENTREF WHERE H.TRCODE = 1 AND");
            Icerir(q.DegisenBelgeler("satis-teklifi"), "FROM LG_007_PURCHOFFER H LEFT JOIN LG_007_CLCARD C ON C.LOGICALREF = H.CLIENTREF WHERE H.TRCODE = 1 AND");
            Icerir(q.SatisTeklifListesi, "FROM LG_007_PURCHOFFER H");
            Icerir(q.SatisTeklifListesi, "H.LOGICALREF > @son ORDER BY H.LOGICALREF");
            Icerir(new Sorgular(7, 2).DegisenBelgeler("satis-siparisi"), "LG_007_02_ORFICHE");
            Dogru(Sorgular.DegisenDogrulanmadi.Length > 0, "ölçülmemiş alanlar listede");
            try { q.DegisenBelgeler("satin-alma-teklifi"); throw new Basarisiz("bilinmeyen tür kabul edildi"); }
            catch (ArgumentException) { }
        }
    }
}
