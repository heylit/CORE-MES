using System;
using System.Collections.Generic;

namespace LogoYardimcisi
{
    // 4172-7: tek malzeme birim ve stok uçları (sahte Logo, saat sabit).
    public static partial class Testler
    {
        static SahteLogo AnlikLogosu()
        {
            var l = new SahteLogo();
            l.Kartlar.Add(new MalzemeKaydi { Ref = 41, Kod = "ORN-M1", Ad = "ORN mil" });
            l.Kartlar.Add(new MalzemeKaydi { Ref = 42, Kod = "ORN-M2", Ad = "ORN burç" });
            l.SahteBirimler["ORN-M1"] = new List<BirimSatiriKaydi>
            {
                new BirimSatiriKaydi { Kod = "KG", Ad = "ORN kilo", AnaBirim = false, Carpan1 = 1m, Carpan2 = 2.5m, Sira = 2 },
                new BirimSatiriKaydi { Kod = "ADET", Ad = "ORN adet", AnaBirim = true, Carpan1 = 1m, Carpan2 = 1m, Sira = 1 },
            };
            l.SahteStoklar["ORN-M1"] = new List<AmbarStokKaydi>
            {
                new AmbarStokKaydi { AmbarNo = 1, Miktar = 12.5m }, new AmbarStokKaydi { AmbarNo = 0, Miktar = 3m }, new AmbarStokKaydi { AmbarNo = -1, Miktar = 15.5m },
            };
            return l;
        }

        static void T_4172_7_birimler_sirayla_ana_birim_isaretli()
        {
            var isl = SozlukIslemleri(AnlikLogosu());
            var c = isl.Isle("GET", "/api/Material/ORN-M1/units", EkSorgu(), null);
            Esit(200, c.Durum, "durum");
            var l = EkListe(c.Govde);
            Esit(2, l.Count, "iki birim");
            Esit("ADET", EkNesne(l[0])["code"], "LINENR sırası");
            Esit(true, EkNesne(l[0])["mainUnit"], "ana birim");
            Esit("2.5", EkNesne(l[1])["convFact2"], "çarpan metin");
            Esit(0, EkListe(isl.Isle("GET", "/api/Material/ORN-M2/units", EkSorgu(), null).Govde).Count, "birim seti yoksa boş");
            Esit(404, isl.Isle("GET", "/api/Material/ORN-YOK/units", EkSorgu(), null).Durum, "kart yok 404");
        }

        static void T_4172_7_stok_ambar_basina_toplam_satiri_yok()
        {
            var isl = SozlukIslemleri(AnlikLogosu());
            var l = EkListe(isl.Isle("GET", "/api/Material/ORN-M1/stock", EkSorgu(), null).Govde);
            Esit(2, l.Count, "-1 toplam satırı gelmez");
            Esit(0, EkNesne(l[0])["warehouseNr"], "ambar sırası");
            Esit("12.5", EkNesne(l[1])["onHand"], "miktar metin");
            Esit(404, isl.Isle("GET", "/api/Material/ORN-YOK/stock", EkSorgu(), null).Durum, "kart yok 404");
            Esit(404, isl.Isle("POST", "/api/Material/ORN-M1/stock", EkSorgu(), "{}").Durum, "yalnız GET");
            Esit(404, isl.Isle("DELETE", "/api/Material/ORN-M1/units", EkSorgu(), null).Durum, "DELETE yok");
        }

        static void T_4172_7_sorgular_yalniz_select_parametreli()
        {
            var q = new Sorgular(7, 3);
            Sorgular.YalnizOkuma(q.MalzemeBirimleriSorgusu);
            Sorgular.YalnizOkuma(q.MalzemeStoguSorgusu);
            Icerir(q.MalzemeBirimleriSorgusu, "LG_007_UNITSETL L ON L.UNITSETREF = I.UNITSETREF WHERE I.LOGICALREF = @ref");
            Icerir(q.MalzemeStoguSorgusu, "FROM LG_007_03_GNTOTST T WHERE T.STOCKREF = @ref AND T.INVENNO >= 0");
        }
    }
}
