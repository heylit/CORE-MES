using System;
using System.Collections.Generic;
using System.Linq;

namespace LogoYardimcisi
{
    // 4172-5 satın alma siparişi: liste, cariye göre, malzeme geçmişi, onay durumu. Saat Isl()'de sabittir.
    // Logo Objects Post true dedi ama kayıt değişmedi: geri okumanın yakaladığını sınar.
    sealed class GuncellemeyenYazici : ILogoYazici
    {
        readonly SahteLogo s;
        public GuncellemeyenYazici(SahteLogo s) { this.s = s; }
        public LogoHatasi XmlEkle(int nesne, string kok, string xml) { return s.XmlEkle(nesne, kok, xml); }
        public LogoHatasi AlanlaEkle(int nesne, AlanListesi baslik, List<AlanListesi> satirlar, AlanListesi son, out int yeniRef) { return s.AlanlaEkle(nesne, baslik, satirlar, son, out yeniRef); }
        public LogoHatasi Guncelle(int nesne, int kayit, AlanListesi baslik, Dictionary<int, AlanListesi> satirlar, List<AlanListesi> yeniSatirlar) { return null; }
        public LogoHatasi Sil(int nesne, int kayit) { return s.Sil(nesne, kayit); }
        public List<int> SatirRefleri(int nesne, int kayit) { return s.SatirRefleri(nesne, kayit); }
        public string DisaAktar(int nesne, int kayit, string kok) { return s.DisaAktar(nesne, kayit, kok); }
        public List<string> AlanDokumu(int nesne, int kayit) { return s.AlanDokumu(nesne, kayit); }
        public string OturumDene() { return s.OturumDene(); }
    }

    public static partial class Testler
    {
        static Dictionary<string, string> Gun(string from, params string[] ek)
        {
            var d = new Dictionary<string, string> { { "from", from } };
            for (var i = 0; i < ek.Length; i += 2) d[ek[i]] = ek[i + 1];
            return d;
        }

        static SahteLogo.Fis SatisSiparisiKoy(SahteLogo s, string no)
        {
            var f = new SahteLogo.Fis();
            f.Ref = 98000 + s.Fisler.Count;
            f.Nesne = Nesne.SatisSiparisi;
            f.Trcode = 1;
            f.No = no;
            f.Cari = Alici;
            f.Tarih = new DateTime(2026, 10, 6);
            var x = new SahteLogo.Satir();
            x.Ref = f.Ref + 1;
            x.Kod = Malzeme;
            x.Miktar = 3;
            x.Ust = f;
            f.Satirlar.Add(x);
            s.Fisler.Add(f);
            return f;
        }

        static void T_4172_5_liste_yalniz_satin_alma_siparisi_imlecle_ve_cariye_gore()
        {
            var s = Logo();
            s.CariEkle("SATICI-2", false);
            var r1 = Ref(C(s, "POST", "/api/PurchaseOrder/AddRich", Siparis("SP-ORN-1", SiparisSatiri(Malzeme, 6))));
            var ikinci = Siparis("SP-ORN-2", SiparisSatiri(Malzeme, 2));
            ikinci["arpCode"] = "SATICI-2";
            var r2 = Ref(C(s, "POST", "/api/PurchaseOrder/AddRich", ikinci));
            SatisSiparisiKoy(s, "SS-ORN-1");
            var c = C(s, "GET", "/api/PurchaseOrder/list", null, Gun("2026-01-01"));
            var veri = Dizi(c, "data");
            Esit(2, veri.Length, "satış siparişi gelmez");
            var ilk = (Dictionary<string, object>)veri[0];
            Esit(r1, (int)ilk["logicalRef"], "kayıt sırası");
            Esit(Satici, ilk["arpCode"], "cari");
            Esit(4, (int)ilk["status"], "durum");
            Esit(r2, (int)((Dictionary<string, object>)Dizi(C(s, "GET", "/api/PurchaseOrder/list", null, Gun("2026-01-01", "since", r1.ToString())), "data")[0])["logicalRef"], "imleç");
            var cari = Dizi(C(s, "GET", "/api/PurchaseOrder/byArp/SATICI-2", null, Gun("2026-01-01")), "data");
            Esit(1, cari.Length, "yalnız o cari");
            Esit(r2, (int)((Dictionary<string, object>)cari[0])["logicalRef"], "carinin siparişi");
            Esit(0, Dizi(C(s, "GET", "/api/PurchaseOrder/list", null, Gun("2026-11-01")), "data").Length, "from'dan eski gelmez");
            Esit(400, C(s, "GET", "/api/PurchaseOrder/list", null).Durum, "from zorunlu");
        }

        static void T_4172_5_malzeme_gecmisi_en_yeni_once_sevk_miktariyla()
        {
            var s = Logo();
            C(s, "POST", "/api/PurchaseOrder/AddRich", Siparis("SP-ORN-3", SiparisSatiri(Malzeme, 6)));
            var yeni = Siparis("SP-ORN-4", SiparisSatiri(Malzeme, 8), SiparisSatiri("TMI-ERP-TEST-002", 1));
            yeni["date"] = "12.10.2026";
            var c4 = C(s, "POST", "/api/PurchaseOrder/AddRich", yeni);
            s.SevkMiktarlari[Satirlar(c4, "order")[0]] = 5;
            SatisSiparisiKoy(s, "SS-ORN-2");
            var g = C(s, "GET", "/api/PurchaseOrder/history", null, Gun("2026-01-01", "item", Malzeme));
            var l = (object[])g.Govde;
            Esit(2, l.Length, "iki satın alma satırı; satış ve başka malzeme gelmez");
            var ilk = (Dictionary<string, object>)l[0];
            Esit("SP-ORN-4", ilk["number"], "en yeni önce");
            Esit(5m, Convert.ToDecimal(ilk["shippedAmount"]), "sevk");
            Esit(400, C(s, "GET", "/api/PurchaseOrder/history", null, Gun("2026-01-01")).Durum, "item zorunlu");
        }

        static void T_4172_5_durum_yalniz_order_status_yazar_ve_geri_okur()
        {
            var s = Logo();
            var r = Ref(C(s, "POST", "/api/PurchaseOrder/AddRich", Siparis("SP-ORN-5", SiparisSatiri(Malzeme, 6))));
            var c = C(s, "POST", "/api/PurchaseOrder/SP-ORN-5/status", N("status", 1));
            Dogru(Basari(c), Json.Yaz(c.Govde));
            Esit(1, s.Fisler.First(x => x.Ref == r).Durum, "Logo'da öneri");
            Esit(0, s.SonGuncellenenSatirlar.Count, "satırlara dokunulmaz");
            Esit(400, C(s, "POST", "/api/PurchaseOrder/SP-ORN-5/status", N("status", 2)).Durum, "ölçülmemiş değer");
            var once = s.Cagrilar.Count;
            Dogru(Basari(C(s, "POST", "/api/PurchaseOrder/SP-ORN-5/status", N("status", 1))), "aynı durum");
            Esit(once, s.Cagrilar.Count, "aynı durumda Logo'ya gidilmez");
            Dogru(Basari(C(s, "POST", "/api/PurchaseOrder/SP-ORN-5/cancel", N())), "iptal");
            Icerir(Hata(C(s, "POST", "/api/PurchaseOrder/SP-ORN-5/status", N("status", 4))), "iptal");
            Icerir(Hata(C(s, "POST", "/api/PurchaseOrder/SP-YOK/status", N("status", 4))), "Order not found");
        }

        static void T_4172_5_durum_geri_okuma_tutmazsa_basari_donmez()
        {
            var s = Logo();
            C(s, "POST", "/api/PurchaseOrder/AddRich", Siparis("SP-ORN-6", SiparisSatiri(Malzeme, 6)));
            var isl = new Islemler(new GuncellemeyenYazici(s), s, TestAyari(), () => new DateTime(2026, 10, 21, 9, 5, 7));
            Icerir(Hata(C(isl, "POST", "/api/PurchaseOrder/SP-ORN-6/status", N("status", 1), new Dictionary<string, string>())), "SQL doğrulaması tutmadı");
        }

        static void T_4172_5_sorgular_yalniz_select_ve_trcode_2_sabit()
        {
            var q = new Sorgular(7, 3);
            foreach (var m in q.SatinAlmaSorgulari())
            {
                Sorgular.YalnizOkuma(m);
                Icerir(m, "O.TRCODE = 2");
                Icerir(m, "LG_007_03_ORFICHE");
                Icermez(m, "@tr");
            }
            Icerir(q.SatinAlmaCariBasliklari, "C.CODE = @kod");
            Icerir(q.SatinAlmaGecmisi, "I.CODE = @kod");
            Icerir(q.SatinAlmaGecmisi, "ORDER BY O.DATE_ DESC");
        }
    }
}
