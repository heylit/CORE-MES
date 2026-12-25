using System;
using System.Collections.Generic;
using System.Linq;

namespace LogoYardimcisi
{
    // 5126: satış siparişinin proje kodu sonradan; sahte Logo'yla. Veri uydurmadır (ORN).
    public static partial class Testler
    {
        static SahteLogo ProjeliSiparisLogosu(bool sevkli)
        {
            var s = DegisiklikLogosu();
            s.Projeler.Add(new ProjeKaydi { Ref = 81, Kod = TeklifProjesiA, Ad = "ORN proje A" });
            s.Projeler.Add(new ProjeKaydi { Ref = 82, Kod = TeklifProjesiB, Ad = "ORN proje B" });
            if (!sevkli) s.SatisSevkleri.Clear();
            return s;
        }

        static Cevap SiparisProje(SahteLogo s, int r, string no, string kod, string beklenen)
        {
            return C(Isl(s), "POST", "/api/SalesOrder/" + r + "/project", N("number", no, "projectCode", kod, "expectedProjectCode", beklenen), new Dictionary<string, string>());
        }

        static void ProjeYazilmadi(SahteLogo s, Cevap c, string neden, string kalan)
        {
            Dogru(!Basari(c), "yazılmamalı: " + neden);
            Esit(200, c.Durum, "ret 404 değildir");
            Icerir(Convert.ToString(Z(c)["error"]), neden);
            Esit(0, GuncelleSayisi(s), "Logo'ya yazma yok");
            Esit(kalan, Fisi(s, SiparisNo).Proje, "Logo'daki kod kalır");
        }

        static void T_5126_projesiz_siparise_kod_yazilir_baska_alan_degismez()
        {
            var s = ProjeliSiparisLogosu(false);
            var adet = s.Fisler.Count;
            var p = SiparisProje(s, SiparisNo, "ORN-SS-9", TeklifProjesiA, null);
            Dogru(Basari(p), Json.Yaz(p.Govde));
            Esit(TeklifProjesiA, Z(p)["projectCode"], "geri okunan");
            Esit(TeklifProjesiA, Fisi(s, SiparisNo).Proje, "aynı sipariş");
            Esit(adet, s.Fisler.Count, "yeni sipariş açılmaz");
            Esit("Guncelle " + Nesne.SatisSiparisi + " " + SiparisNo + " PROJECT_CODE=" + TeklifProjesiA, s.Cagrilar.Last(x => x.StartsWith("Guncelle ")).Trim(), "yalnız başlık proje kodu");
            Dogru(Basari(SiparisProje(s, SiparisNo, "ORN-SS-9", TeklifProjesiB, TeklifProjesiA)), "CORE'da proje değişince yeni kod");
            Esit(TeklifProjesiB, Fisi(s, SiparisNo).Proje, "yeni kod");
            var yazma = GuncelleSayisi(s);
            Dogru(Basari(SiparisProje(s, SiparisNo, "ORN-SS-9", TeklifProjesiB, TeklifProjesiA)), "zaten o kod: başarı");
            Esit(yazma, GuncelleSayisi(s), "yineleme yazmaz");
        }

        static void T_5126_sevkli_iptal_elle_degismis_ve_baska_siparise_yazilmaz()
        {
            var s = ProjeliSiparisLogosu(true);
            ProjeYazilmadi(s, SiparisProje(s, SiparisNo, "ORN-SS-9", TeklifProjesiA, null), "sevk edilmiş", null);
            s.SatisSevkleri[SiparisSevkli][0].FaturaNo = "ORN-FT-9";
            ProjeYazilmadi(s, SiparisProje(s, SiparisNo, "ORN-SS-9", TeklifProjesiA, null), "faturalanmış", null);
            s = ProjeliSiparisLogosu(false);
            ProjeYazilmadi(s, SiparisProje(s, SiparisNo, "ORN-SS-10", TeklifProjesiA, null), "siparişi değil", null);
            ProjeYazilmadi(s, SiparisProje(s, 999999, "ORN-SS-9", TeklifProjesiA, null), "bulunamadı", null);
            ProjeYazilmadi(s, SiparisProje(s, SiparisNo, "ORN-SS-9", "ORN.PRJ.YOK", null), "Logo'da yok; önce proje kartı açılmalı", null);
            Fisi(s, SiparisNo).Proje = TeklifProjesiB;
            ProjeYazilmadi(s, SiparisProje(s, SiparisNo, "ORN-SS-9", TeklifProjesiA, null), "elle değişmiş", TeklifProjesiB);
            Fisi(s, SiparisNo).Proje = null;
            Fisi(s, SiparisNo).Iptal = true;
            ProjeYazilmadi(s, SiparisProje(s, SiparisNo, "ORN-SS-9", TeklifProjesiA, null), "iptal", null);
        }

        static void T_5126_eksik_istek_ve_geri_okuma_tutmazligi()
        {
            var s = ProjeliSiparisLogosu(false);
            foreach (var g in new[] { N("projectCode", TeklifProjesiA), N("number", "ORN-SS-9"), N("number", "ORN-SS-9", "projectCode", ""), N("number", "ORN-SS-9", "projectCode", TeklifProjesiA, "expectedProjectCode", new string('X', 200)) })
                Esit(400, C(Isl(s), "POST", "/api/SalesOrder/" + SiparisNo + "/project", g, new Dictionary<string, string>()).Durum, Json.Yaz(g));
            Esit(0, GuncelleSayisi(s), "yazma yok");
            s.ProjeGeriOkunmaz = true;
            Dogru(!Basari(SiparisProje(s, SiparisNo, "ORN-SS-9", TeklifProjesiA, null)), "Logo başarı dese de okunan kod tutmazsa başarı denmez");
        }
    }
}
