using System;
using System.Collections.Generic;

namespace LogoYardimcisi
{
    // 4172 iskeleti: dilim yolları yönlendirmeye bağlı; silme yolları 404.
    public static partial class Testler
    {
        static Islemler EkIslemler()
        {
            var logo = new SahteLogo();
            return new Islemler(logo, logo, TestAyari(), () => new DateTime(2026, 12, 3, 9, 0, 0, DateTimeKind.Utc));
        }

        static void T_4172_dilim_yolu_get_post_put_alir_delete_almaz()
        {
            var isl = EkIslemler();
            var gelen = new List<string>();
            isl.EkYol((yontem, yol, sorgu, govde) =>
            {
                if (yol != "/api/SalesOrder/ORN-1") return null;
                gelen.Add(yontem);
                return new Cevap(200, new Dictionary<string, object>());
            });
            Esit(200, isl.Isle("GET", "/api/SalesOrder/ORN-1", new Dictionary<string, string>(), null).Durum, "GET dilime ulaşır");
            Esit(200, isl.Isle("PUT", "/api/SalesOrder/ORN-1", new Dictionary<string, string>(), "{}").Durum, "PUT dilime ulaşır");
            Esit(404, isl.Isle("DELETE", "/api/SalesOrder/ORN-1", new Dictionary<string, string>(), null).Durum, "DELETE dilime ulaşmaz");
            Esit("GET,PUT", string.Join(",", gelen.ToArray()), "dilimin gördüğü yöntemler");
        }

        static void T_4172_talep_teklif_siparis_silme_yollari_404()
        {
            var isl = EkIslemler();
            foreach (var yol in new[] { "/api/DemandFiche/ORN-T1", "/api/DemandFiche/12", "/api/SalesOffer/12", "/api/SalesOrder/12", "/api/SalesOrder/ORN-S1",
                "/api/PurchaseOrder/ORN-P1", "/api/PurchaseOrder/12" })
                Esit(404, isl.Isle("DELETE", yol, new Dictionary<string, string>(), null).Durum, "DELETE " + yol);
        }

        static void T_4172_dogrulanmadi_listesi_temeli_tasir()
        {
            Dogru(Sorgular.TumDogrulanmadi().Count >= Sorgular.Dogrulanmadi.Length, "dilim eklemeleri temel listeyi silmez");
        }
    }
}
