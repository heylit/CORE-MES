using System;
using System.Collections.Generic;
using System.Linq;

namespace LogoYardimcisi
{
    // 4540 (3): hizmet kartı araması; yalnız GET, yalnız istenen yöndeki kullanımdaki kartlar, kısa ve uzun arama reddedilir.
    public static partial class Testler
    {
        static Dictionary<string, string> Q(string q) { return new Dictionary<string, string> { { "q", q } }; }

        static void T_4540_hizmet_karti_aramasi_yone_gore_kullanimdaki_kartlari_doner()
        {
            var s = Logo();
            s.HizmetEkle("ORN-HZ-KAPLAMA", 1);
            s.HizmetEkle("ORN-HZ-TASLAMA", 1);
            s.HizmetEkle("ORN-HZ-KAPLAMA-V", 2);
            s.HizmetEkle("ORN-HZ-KAPLAMA-ESKI", 1);
            s.Hizmetler.First(x => x.Item1.Kod == "ORN-HZ-KAPLAMA-ESKI").Item1.Pasif = true;
            var c = C(s, "GET", "/api/PurchaseService/search", null, Q("kaplama"));
            Esit(200, c.Durum, "okundu");
            var l = (object[])c.Govde;
            Esit(1, l.Length, "yalnız alınan ve kullanımdaki kart");
            Esit("ORN-HZ-KAPLAMA", ((Dictionary<string, object>)l[0])["code"], "kod");
            Esit(1, ((object[])C(s, "GET", "/api/SalesService/search", null, Q("kaplama")).Govde).Length, "verilen yön ayrı");
            Esit(400, C(s, "GET", "/api/PurchaseService/search", null, Q("ka")).Durum, "kısa arama");
            Esit(400, C(s, "GET", "/api/PurchaseService/search", null, Q(new string('x', 101))).Durum, "uzun arama");
            Dogru(C(s, "POST", "/api/PurchaseService/search", "{}", Q("kaplama")).Durum != 200, "yalnız GET");
            Sorgular.YalnizOkuma(new Sorgular(1, 1).HizmetAraSorgusu);
        }
    }
}
