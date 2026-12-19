using System;
using System.Collections.Generic;

namespace LogoYardimcisi
{
    // 4172-1: satış siparişi okuma uçları sahte Logo'yla. Saat sabit (Isl).
    public static partial class Testler
    {
        static SatisSiparisiIcerigi SatisOrnegi(int r, string no, string cari, DateTime tarih)
        {
            var x = new SatisSiparisiIcerigi();
            x.Baslik.Ref = r;
            x.Baslik.No = no;
            x.Baslik.CariKodu = cari;
            x.Baslik.Tarih = tarih;
            x.Baslik.Durum = 4;
            x.Baslik.Brut = 1200m;
            x.Baslik.Kdv = 200m;
            x.Baslik.Net = 1200m;
            x.Baslik.OdemePlani = "ORN-30G";
            x.Baslik.Proje = "ORN-PRJ";
            x.Baslik.Degisme = new DateTime(2026, 11, 20, 10, 0, 0);
            var s = new SatisSiparisiSatiri();
            s.Ref = r * 10 + 1;
            s.SiraNo = 1;
            s.Kod = Malzeme;
            s.Birim = "ADET";
            s.Durum = 4;
            s.Miktar = 10m;
            s.Sevk = 4m;
            s.Fiyat = 100m;
            s.Tutar = 1000m;
            s.Kdv = 20m;
            s.Termin = new DateTime(2026, 12, 15);
            var g = new SatisSevkBagi();
            g.SatirRef = s.Ref;
            g.IrsaliyeRef = 900 + r;
            g.IrsaliyeNo = "ORN-IRS-" + r;
            g.IrsaliyeTuru = 8;
            g.Miktar = 4m;
            g.FaturaNo = "ORN-FAT-" + r;
            g.Tarih = new DateTime(2026, 11, 25);
            s.Sevkler.Add(g);
            x.Satirlar.Add(s);
            return x;
        }

        static SahteLogo SatisLogosu()
        {
            var s = Logo();
            s.SatisSiparisleriVeri.Add(SatisOrnegi(5, "ORN-SS-1", Alici, new DateTime(2026, 11, 1)));
            s.SatisSiparisleriVeri.Add(SatisOrnegi(7, "ORN-SS-2", "ORN-ALICI-2", new DateTime(2026, 11, 10)));
            s.SatisSiparisleriVeri.Add(SatisOrnegi(3, "ORN-SS-0", Alici, new DateTime(2026, 9, 1)));
            return s;
        }

        static Dictionary<string, string> Sorgu(params string[] kv)
        {
            var d = new Dictionary<string, string>();
            for (var i = 0; i + 1 < kv.Length; i += 2) d[kv[i]] = kv[i + 1];
            return d;
        }

        static void T_4172_1_satis_listesi_tarih_cari_ve_imlecle_suzer()
        {
            var s = SatisLogosu();
            var c = C(s, "GET", "/api/SalesOrder/list", null, Sorgu("from", "2026-10-01"));
            Esit(200, c.Durum, "liste");
            var d = (object[])Z(c)["data"];
            Esit(2, d.Length, "from öncesi sipariş gelmez");
            Esit("ORN-SS-1", ((Dictionary<string, object>)d[0])["number"], "LOGICALREF sırası");
            Esit(null, Z(c)["next"], "dolu olmayan sayfada next yok");
            var cari = (object[])Z(C(s, "GET", "/api/SalesOrder/list", null, Sorgu("from", "2026-10-01", "arp", "ORN-ALICI-2")))["data"];
            Esit(1, cari.Length, "arp süzgeci");
            var imlec = (object[])Z(C(s, "GET", "/api/SalesOrder/list", null, Sorgu("from", "2026-10-01", "since", "5")))["data"];
            Esit(1, imlec.Length, "since sonrası");
            Esit("ORN-SS-2", ((Dictionary<string, object>)imlec[0])["number"], "since imleci");
            var b = (Dictionary<string, object>)d[0];
            Esit("ORN-30G", b["paymentPlan"], "ödeme planı kodu");
            Esit("ORN-PRJ", b["project"], "proje kodu");
            Esit(200m, Convert.ToDecimal(b["totalVat"]), "KDV toplamı");
        }

        static void T_4172_1_satis_listesi_from_zorunlu()
        {
            Esit(400, C(SatisLogosu(), "GET", "/api/SalesOrder/list", null).Durum, "from yok");
        }

        static void T_4172_1_satis_icerigi_satir_ve_sevk_fatura_bagi()
        {
            var c = C(SatisLogosu(), "GET", "/api/SalesOrder/ORN-SS-1/content", null);
            Esit(200, c.Durum, "içerik");
            var satir = (Dictionary<string, object>)((object[])Z(c)["lines"])[0];
            Esit(Malzeme, satir["code"], "satır kodu");
            Esit(4m, Convert.ToDecimal(satir["shippedQuantity"]), "sevk edilen");
            Esit(4, satir["status"], "4635 D1: satır onay durumu (ORFLINE.STATUS)");
            var sevk = (Dictionary<string, object>)((object[])satir["dispatches"])[0];
            Esit("ORN-IRS-5", sevk["dispatchNo"], "irsaliye bağı");
            Esit("ORN-FAT-5", sevk["invoiceNo"], "fatura bağı");
            Esit(false, sevk["return"], "8 satış irsaliyesi, iade değil");
            Esit(404, C(SatisLogosu(), "GET", "/api/SalesOrder/ORN-YOK/content", null).Durum, "olmayan sipariş");
        }

        static void T_4464_satis_satiri_doviz_fiyati_ve_turu_ayri_doner()
        {
            var s = SatisLogosu();
            var st = s.SatisSiparisleriVeri[0].Satirlar[0];
            st.DovizFiyati = 2.5m;
            st.DovizTuru = 1;
            st.SatirKuru = 40m;
            var satir = (Dictionary<string, object>)((object[])Z(C(s, "GET", "/api/SalesOrder/ORN-SS-1/content", null))["lines"])[0];
            Esit(100m, Convert.ToDecimal(satir["price"]), "PRICE (TL) aynen");
            Esit(2.5m, Convert.ToDecimal(satir["currencyPrice"]), "PRPRICE döviz fiyatı");
            Esit(1, Convert.ToInt32(satir["currencyType"]), "PRCURR");
            Esit(40m, Convert.ToDecimal(satir["lineRate"]), "satır TRRATE");
            var bos = (Dictionary<string, object>)((object[])Z(C(s, "GET", "/api/SalesOrder/ORN-SS-2/content", null))["lines"])[0];
            Esit(null, bos["currencyPrice"], "PRPRICE yoksa null, PRICE'tan uydurulmaz");
            Esit(null, bos["currencyType"], "PRCURR yoksa null");
            Esit(null, bos["lineRate"], "TRRATE yoksa null");
            Icerir(new Sorgular(1, 1).SatisSiparisiSatirlari(), "U.CODE, L.PRPRICE, L.PRCURR, L.TRRATE, L.STATUS FROM");
        }

        static void T_4172_1_ayni_numarali_iki_satis_siparisi_409()
        {
            var s = SatisLogosu();
            s.SatisSiparisleriVeri.Add(SatisOrnegi(9, "ORN-SS-1", Alici, new DateTime(2026, 11, 2)));
            var c = C(s, "GET", "/api/SalesOrder/ORN-SS-1/content", null);
            Esit(409, c.Durum, "birden çok");
            Icerir(Hata(c), "satış siparişi");
        }

        static void T_4172_1_malzemeyi_tasiyan_acik_satislar()
        {
            var s = SatisLogosu();
            s.SatisSiparisleriVeri[1].Satirlar[0].Kapali = true;
            s.SatisSiparisleriVeri[2].Baslik.Iptal = true;
            var c = C(s, "GET", "/api/SalesOrder/byItem/" + Malzeme, null);
            Esit(200, c.Durum, "byItem");
            var d = (object[])c.Govde;
            Esit(1, d.Length, "kapalı satır ve iptal sipariş gelmez");
            Esit("ORN-SS-1", ((Dictionary<string, object>)d[0])["number"], "açık sipariş");
        }

        static void T_4172_1_satis_yollari_yalniz_get_silme_404()
        {
            var s = SatisLogosu();
            Esit(404, C(s, "POST", "/api/SalesOrder/list", "{}").Durum, "POST liste yok");
            Esit(404, C(s, "DELETE", "/api/SalesOrder/ORN-SS-1/content", null).Durum, "DELETE yok");
            Esit(404, C(s, "DELETE", "/api/SalesOrder/byItem/" + Malzeme, null).Durum, "DELETE yok");
        }

        static void T_4172_1_satis_sorgulari_yalniz_select_ve_parametreli()
        {
            var q = new Sorgular(1, 1);
            foreach (var sql in new[] { q.SatisSiparisleri(), q.SatisSiparisiBasligi(), q.SatisSiparisiSatirlari(), q.SatisSiparisiSevkleri(), q.MalzemeninAcikSatislari() })
            {
                Sorgular.YalnizOkuma(sql);
                Icerir(sql, "LG_001_");
                Icermez(sql, "'");
            }
            Icerir(q.SatisSiparisleri(), "@cari");
            Icerir(q.MalzemeninAcikSatislari(), "@kod");
            Icerir(q.SatisSiparisiBasligi(), "O.TRCODE = 1 AND");
        }
    }
}
