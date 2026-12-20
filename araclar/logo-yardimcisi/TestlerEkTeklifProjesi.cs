using System;
using System.Collections.Generic;
using System.Linq;

namespace LogoYardimcisi
{
    // 4636 C: satış teklifinde proje kodu (AddRich projectCode, proje ucu); sahte Logo'yla, saat sabit. Veri uydurmadır (ORN).
    public static partial class Testler
    {
        const string TeklifProjesiA = "ORN.PRJ.A", TeklifProjesiB = "ORN.PRJ.B";

        static Islemler ProjeliIsl(SahteLogo s, bool olculdu)
        {
            var a = Ayar.Coz("port=4190\nanahtar=0123456789abcdef0123\nlogo_kullanici=deneme\nlogo_parola=x\nfirma_no=1\ndonem_no=1\nsql_baglanti=x\n"
                + (olculdu ? "teklif_proje_alani=PROJECT_CODE\n" : ""));
            return new Islemler(s, s, a, () => new DateTime(2026, 10, 21, 9, 5, 7));
        }

        static SahteLogo ProjeliLogo()
        {
            var s = Logo();
            s.Projeler.Add(new ProjeKaydi { Ref = 81, Kod = TeklifProjesiA, Ad = "ORN proje A" });
            s.Projeler.Add(new ProjeKaydi { Ref = 82, Kod = TeklifProjesiB, Ad = "ORN proje B" });
            return s;
        }

        static Dictionary<string, object> ProjeliTeklif(string no, string proje)
        {
            var g = N("number", no, "date", "25.09.2026", "arpCode", Alici, "status", 1,
                "lines", new[] { N("type", 0, "masterCode", Malzeme, "quantity", 2, "price", 100, "vatRate", 20, "unitCode", "ADET") });
            if (proje != null) g["projectCode"] = proje;
            return g;
        }

        static int TeklifRefi(Cevap c) { return Convert.ToInt32(Z(c)["logicalRef"]); }

        static void T_4636_C_teklif_proje_koduyla_acilir_ve_cevapta_yankilanir()
        {
            var s = ProjeliLogo();
            var c = C(ProjeliIsl(s, true), "POST", "/api/SalesOffer/AddRich", ProjeliTeklif("ORN-TKP-1", TeklifProjesiA), new Dictionary<string, string>());
            Dogru(Basari(c), Json.Yaz(c.Govde));
            Esit(TeklifProjesiA, Z(c)["projectCode"], "yankılanan kod SQL'den okunan");
            Esit(TeklifProjesiA, s.SonBaslik.Deger("PROJECT_CODE"), "ölçülen alan adıyla yazılır");
            Esit(TeklifProjesiA, s.Fisler.Last().Proje, "Logo'da teklifin projesi");
        }

        static void T_4636_C_alan_olculmeden_proje_yazilmaz_ve_yankilanmaz()
        {
            var s = ProjeliLogo();
            var c = C(ProjeliIsl(s, false), "POST", "/api/SalesOffer/AddRich", ProjeliTeklif("ORN-TKP-2", TeklifProjesiA), new Dictionary<string, string>());
            Dogru(Basari(c), Json.Yaz(c.Govde));
            Dogru(!Z(c).ContainsKey("projectCode"), "cevapta projectCode yok: CORE projesiz gitti sayar");
            Dogru(!s.SonBaslik.Var("PROJECT_CODE"), "alan yazılmaz");
            var p = C(ProjeliIsl(s, false), "POST", "/api/SalesOffer/" + TeklifRefi(c) + "/project", N("projectCode", TeklifProjesiA), new Dictionary<string, string>());
            Esit(501, p.Durum, "proje ucu kapalı");
        }

        static void T_4636_C_logoda_olmayan_proje_reddedilir()
        {
            var s = ProjeliLogo();
            var c = C(ProjeliIsl(s, true), "POST", "/api/SalesOffer/AddRich", ProjeliTeklif("ORN-TKP-3", "ORN.PRJ.YOK"), new Dictionary<string, string>());
            Dogru(!Basari(c), "teklif açılmaz");
            Icerir(Convert.ToString(Z(c)["error"]), "Logo'da yok");
            Dogru(s.Fisler.All(x => x.No != "ORN-TKP-3"), "kayıt yok");
        }

        static void T_4636_C_projesiz_teklife_kod_sonradan_yazilir_ikinci_teklif_acilmaz()
        {
            var s = ProjeliLogo();
            var isl = ProjeliIsl(s, true);
            var c = C(isl, "POST", "/api/SalesOffer/AddRich", ProjeliTeklif("ORN-TKP-4", null), new Dictionary<string, string>());
            var r = TeklifRefi(c);
            var adet = s.Fisler.Count;
            var p = C(isl, "POST", "/api/SalesOffer/" + r + "/project", N("projectCode", TeklifProjesiA, "expectedProjectCode", null), new Dictionary<string, string>());
            Dogru(Basari(p), Json.Yaz(p.Govde));
            Esit(TeklifProjesiA, Z(p)["projectCode"], "geri okunan");
            Esit(TeklifProjesiA, s.Fisler.First(x => x.Ref == r).Proje, "aynı teklif");
            Esit(adet, s.Fisler.Count, "yeni kayıt açılmaz");
            Icerir(s.Cagrilar.Last(), "Guncelle " + Nesne.SatisTeklifi + " " + r + " PROJECT_CODE=" + TeklifProjesiA);
            var degis = C(isl, "POST", "/api/SalesOffer/" + r + "/project", N("projectCode", TeklifProjesiB, "expectedProjectCode", TeklifProjesiA), new Dictionary<string, string>());
            Dogru(Basari(degis), "CORE'da proje değişince yeni kod");
            Esit(TeklifProjesiB, s.Fisler.First(x => x.Ref == r).Proje, "yeni kod");
            var yazma = GuncelleSayisi(s);
            Dogru(Basari(C(isl, "POST", "/api/SalesOffer/" + r + "/project", N("projectCode", TeklifProjesiB, "expectedProjectCode", TeklifProjesiA), new Dictionary<string, string>())), "zaten o kod: başarı");
            Esit(yazma, GuncelleSayisi(s), "yazma yok");
        }

        static void T_4636_C_logoda_elle_degismis_kod_ezilmez()
        {
            var s = ProjeliLogo();
            var isl = ProjeliIsl(s, true);
            var r = TeklifRefi(C(isl, "POST", "/api/SalesOffer/AddRich", ProjeliTeklif("ORN-TKP-5", TeklifProjesiA), new Dictionary<string, string>()));
            var p = C(isl, "POST", "/api/SalesOffer/" + r + "/project", N("projectCode", TeklifProjesiB, "expectedProjectCode", null), new Dictionary<string, string>());
            Dogru(!Basari(p), "beklenen boş, Logo'da A: yazılmaz");
            Icerir(Convert.ToString(Z(p)["error"]), "elle değişmiş");
            Esit(TeklifProjesiA, s.Fisler.First(x => x.Ref == r).Proje, "Logo'daki kod kalır");
            Esit(404, C(isl, "POST", "/api/SalesOffer/999999/project", N("projectCode", TeklifProjesiA), new Dictionary<string, string>()).Durum, "olmayan teklif");
            Esit(400, C(isl, "POST", "/api/SalesOffer/" + r + "/project", N("projectCode", ""), new Dictionary<string, string>()).Durum, "boş kod");
        }

        static void T_4636_C_ayar_alan_adi_denetlenir()
        {
            var hata = false;
            try { Ayar.Coz("port=4190\nanahtar=0123456789abcdef0123\nlogo_kullanici=x\nfirma_no=1\ndonem_no=1\nsql_baglanti=x\nteklif_proje_alani=PROJE; DROP"); }
            catch (GecersizIstek) { hata = true; }
            Dogru(hata, "alan adı yalnız büyük harf, rakam, alt çizgi");
            Esit(null, TestAyari().TeklifProjeAlani, "varsayılan yok");
        }
        static void T_4636_C_ayar_bosken_teklif_okumasi_proje_sutununa_bakmaz()
        {
            var q = new Sorgular(1, 1);
            foreach (var r in new[] { false, true })
            {
                Dogru(!q.TeklifSorgusu(r).Contains("PROJECTREF") && !q.TeklifSorgusu(r).Contains("PROJECT "), "ayar boş: bugünkü sorgu " + q.TeklifSorgusu(r));
                Esit(8, SecimSutunu(q.TeklifSorgusu(r)), "8 sütun");
            }
            q.TeklifProjesi = true;
            Icerir(q.TeklifSorgusu(true), "PR.LOGICALREF = T.PROJECTREF");
            Icerir(q.TeklifSorgusu(false), "PR.LOGICALREF = T.PROJECTREF");
            Esit(9, SecimSutunu(q.TeklifSorgusu(true)), "9 sütun");
            Dogru(!new SqlOkuma(TestAyari()).TeklifBasligiSorgusu(true).Contains("PROJECTREF"), "okuyucu: ayar boşken projesiz sorgu");
            var olculen = Ayar.Coz("port=4190\nanahtar=0123456789abcdef0123\nlogo_kullanici=x\nfirma_no=1\ndonem_no=1\nsql_baglanti=x\nteklif_proje_alani=PROJECT_CODE\n");
            Icerir(new SqlOkuma(olculen).TeklifBasligiSorgusu(false), "T.PROJECTREF");
        }

        static void T_4636_C_proje_ucu_iptal_teklife_ve_logoda_olmayan_projeye_yazmaz()
        {
            var s = ProjeliLogo();
            var isl = ProjeliIsl(s, true);
            var r = TeklifRefi(C(isl, "POST", "/api/SalesOffer/AddRich", ProjeliTeklif("ORN-TKP-6", null), new Dictionary<string, string>()));
            var yazma = GuncelleSayisi(s);
            var yok = C(isl, "POST", "/api/SalesOffer/" + r + "/project", N("projectCode", "ORN.PRJ.YOK", "expectedProjectCode", null), new Dictionary<string, string>());
            Dogru(!Basari(yok), "olmayan proje reddedilir");
            Icerir(Convert.ToString(Z(yok)["error"]), "Logo'da yok");
            Esit(yazma, GuncelleSayisi(s), "yazma yok");
            s.Fisler.First(x => x.Ref == r).Iptal = true;
            var iptal = C(isl, "POST", "/api/SalesOffer/" + r + "/project", N("projectCode", TeklifProjesiA, "expectedProjectCode", null), new Dictionary<string, string>());
            Dogru(!Basari(iptal), "iptal teklif reddedilir");
            Icerir(Convert.ToString(Z(iptal)["error"]), "iptal");
            Esit(yazma, GuncelleSayisi(s), "yazma yok");
            Esit(null, s.Fisler.First(x => x.Ref == r).Proje, "proje değişmedi");
        }
    }
}
