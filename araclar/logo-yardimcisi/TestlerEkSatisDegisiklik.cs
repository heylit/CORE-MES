using System;
using System.Collections.Generic;
using System.Linq;

namespace LogoYardimcisi
{
    // 4172-4: teklif ve satış siparişinde değişiklik, durum ve iptal; sahte Logo'yla, saat sabit (Isl).
    public static partial class Testler
    {
        const int TeklifNo = 8001, TeklifAcik = 8011, TeklifDonen = 8012;
        const int SiparisNo = 7001, SiparisA = 7011, SiparisB = 7012, SiparisSevkli = 7013;

        static SahteLogo.Satir DegisiklikSatiri(int r, string kod, decimal miktar, decimal fiyat)
        {
            return new SahteLogo.Satir { Ref = r, Kod = kod, Miktar = miktar, Fiyat = fiyat, Birim = "ADET" };
        }

        static SahteLogo DegisiklikLogosu()
        {
            var s = Logo();
            var t = new SahteLogo.Fis { Ref = TeklifNo, Nesne = Nesne.SatisTeklifi, Trcode = 1, No = "ORN-TK-1", Cari = Alici, Durum = 1 };
            t.Satirlar.Add(DegisiklikSatiri(TeklifAcik, Malzeme, 5m, 100m));
            var donen = DegisiklikSatiri(TeklifDonen, Malzeme, 3m, 50m);
            donen.SipariseDonen = 3m;
            t.Satirlar.Add(donen);
            foreach (var x in t.Satirlar) x.Ust = t;
            s.Fisler.Add(t);

            var o = new SahteLogo.Fis { Ref = SiparisNo, Nesne = Nesne.SatisSiparisi, Trcode = 1, No = "ORN-SS-9", Cari = Alici, Durum = 4 };
            o.Satirlar.Add(DegisiklikSatiri(SiparisA, Malzeme, 10m, 100m));
            o.Satirlar.Add(DegisiklikSatiri(SiparisB, Malzeme, 5m, 20m));
            o.Satirlar.Add(DegisiklikSatiri(SiparisSevkli, Malzeme, 2m, 30m));
            foreach (var x in o.Satirlar) x.Ust = o;
            s.Fisler.Add(o);
            s.SatisSevkleri[SiparisSevkli] = new List<SatisSevkBagi> { new SatisSevkBagi { SatirRef = SiparisSevkli, IrsaliyeRef = 951, IrsaliyeNo = "ORN-IRS-9", Miktar = 2m } };
            return s;
        }

        static SahteLogo.Fis Fisi(SahteLogo s, int r) { return s.Fisler.First(x => x.Ref == r); }
        static SahteLogo.Satir Satiri(SahteLogo s, int fis, int r) { return Fisi(s, fis).Satirlar.First(x => x.Ref == r); }
        static int GuncelleSayisi(SahteLogo s) { return s.Cagrilar.Count(x => x.StartsWith("Guncelle ")); }

        static Dictionary<string, object> DegisenSatir(int? r, string kod, decimal miktar, decimal fiyat)
        {
            var d = N("type", 0, "masterCode", kod, "quantity", miktar, "price", fiyat, "unitCode", "ADET");
            if (r != null) d["logicalRef"] = r.Value;
            return d;
        }

        static Dictionary<string, object> Kilit(Cevap c, int r)
        {
            return ((object[])Z(c)["lines"]).Cast<Dictionary<string, object>>().First(x => (int)x["logicalRef"] == r);
        }

        static void T_4172_4_teklif_durumu_yazilir_ve_geri_okunur()
        {
            var s = DegisiklikLogosu();
            Dogru(Basari(C(s, "POST", "/api/SalesOffer/" + TeklifNo + "/status", N("status", 4))), "onaylandı yazılır");
            Esit(4, Fisi(s, TeklifNo).Durum, "Logo'da durum");
            Icerir(s.Cagrilar.Last(), "STATUS=4");
            Esit(400, C(s, "POST", "/api/SalesOffer/" + TeklifNo + "/status", N("status", 3)).Durum, "3 geçerli durum değil");
            Esit(404, C(s, "POST", "/api/SalesOffer/99999/status", N("status", 4)).Durum, "olmayan teklif");
            var once = GuncelleSayisi(s);
            Dogru(Basari(C(s, "POST", "/api/SalesOffer/" + TeklifNo + "/status", N("status", 4))), "aynı durum");
            Esit(once, GuncelleSayisi(s), "aynı durumda Logo'ya yazılmaz");
        }

        static void T_4172_4_teklif_degistirilebilirligi_sipariise_donen_satiri_kilitler()
        {
            var c = C(DegisiklikLogosu(), "GET", "/api/SalesOffer/" + TeklifNo + "/editable", null);
            Esit(200, c.Durum, "editable");
            Esit(true, Z(c)["editable"], "teklif değişebilir");
            Esit(true, Kilit(c, TeklifAcik)["editable"], "açık satır");
            Esit(false, Kilit(c, TeklifDonen)["editable"], "siparişe dönmüş satır");
            Icerir((string)Kilit(c, TeklifDonen)["reason"], "siparişe dönmüş");
        }

        static void T_4172_4_teklif_guncellenir_yeni_satir_eklenir_geri_okunur()
        {
            var s = DegisiklikLogosu();
            var c = C(s, "PUT", "/api/SalesOffer/" + TeklifNo, N("lines", new object[]
            {
                DegisenSatir(TeklifAcik, Malzeme, 7m, 110m),
                DegisenSatir(TeklifDonen, Malzeme, 3m, 50m),
                DegisenSatir(null, "TMI-ERP-TEST-002", 2m, 10m),
            }));
            Dogru(Basari(c), "teklif güncellendi: " + Hata(c));
            Esit(7m, Satiri(s, TeklifNo, TeklifAcik).Miktar, "miktar");
            Esit(110m, Satiri(s, TeklifNo, TeklifAcik).Fiyat, "fiyat");
            Esit(3, Fisi(s, TeklifNo).Satirlar.Count, "yeni satır eklendi");
        }

        static void T_4172_4_teklifte_kilitli_satir_degisirse_ve_satir_eksikse_ret()
        {
            var s = DegisiklikLogosu();
            var c = C(s, "PUT", "/api/SalesOffer/" + TeklifNo, N("lines", new object[] { DegisenSatir(TeklifAcik, Malzeme, 5m, 100m), DegisenSatir(TeklifDonen, Malzeme, 4m, 50m) }));
            Dogru(!Basari(c), "siparişe dönmüş satır değişmez");
            Icerir(Hata(c), "siparişe dönmüş");
            c = C(s, "PUT", "/api/SalesOffer/" + TeklifNo, N("lines", new object[] { DegisenSatir(TeklifDonen, Malzeme, 3m, 50m) }));
            Dogru(!Basari(c), "gövdede olmayan satır");
            Icerir(Hata(c), "silinmez");
            Esit(0, GuncelleSayisi(s), "reddedilen gönderim Logo'ya gitmez");
        }

        static void T_4172_4_satis_siparisi_degistirilebilirligi_sevk_ve_fatura()
        {
            var s = DegisiklikLogosu();
            var c = C(s, "GET", "/api/SalesOrder/" + SiparisNo + "/editable", null);
            Esit(true, Kilit(c, SiparisA)["editable"], "açık satır");
            Icerir((string)Kilit(c, SiparisSevkli)["reason"], "sevk edilmiş");
            Icerir((string)Z(c)["reason"], "1 satır");
            s.SatisSevkleri[SiparisSevkli][0].FaturaNo = "ORN-FAT-9";
            Icerir((string)Kilit(C(s, "GET", "/api/SalesOrder/" + SiparisNo + "/editable", null), SiparisSevkli)["reason"], "faturalanmış");
            Esit(404, C(s, "GET", "/api/SalesOrder/99999/editable", null).Durum, "olmayan sipariş");
        }

        static void T_4172_4_satis_siparisi_guncellenir_closeLines_satiri_kapanir_sevkli_dokunulmaz()
        {
            var s = DegisiklikLogosu();
            var c = C(s, "PUT", "/api/SalesOrder/" + SiparisNo, N("orderStatus", 1, "lines", new object[]
            {
                DegisenSatir(SiparisA, Malzeme, 12m, 100m),
                DegisenSatir(SiparisSevkli, Malzeme, 2m, 30m),
            }, "closeLines", new object[] { SiparisB }));
            Dogru(Basari(c), "sipariş güncellendi: " + Hata(c));
            Esit(12m, Satiri(s, SiparisNo, SiparisA).Miktar, "miktar");
            Esit(true, Satiri(s, SiparisNo, SiparisB).Kapali, "closeLines satırı kapatılır, silinmez");
            Esit(3, Fisi(s, SiparisNo).Satirlar.Count, "satır silinmedi");
            Esit(false, Satiri(s, SiparisNo, SiparisSevkli).Kapali, "sevkli satır kapatılmaz");
            Esit(1, Fisi(s, SiparisNo).Durum, "ORDER_STATUS");
            Icermez(s.Cagrilar.Last(), "CANCELLED");
        }

        static void T_4172_4_satis_siparisinde_bilinmeyen_satir_kapanmaz_ret()
        {
            var s = DegisiklikLogosu();
            var c = C(s, "PUT", "/api/SalesOrder/" + SiparisNo, N("lines", new object[] { DegisenSatir(SiparisA, Malzeme, 12m, 100m) }));
            Dogru(!Basari(c), "ne lines'ta ne closeLines'ta olan satır");
            Icerir(Hata(c), "Logo satırı " + SiparisB + " gövdede yok");
            Esit(false, Satiri(s, SiparisNo, SiparisB).Kapali, "sessizce kapanmaz");
            c = C(s, "PUT", "/api/SalesOrder/" + SiparisNo, N("lines", new object[] { DegisenSatir(SiparisA, Malzeme, 12m, 100m) }, "closeLines", new object[] { SiparisB, SiparisSevkli }));
            Icerir(Hata(c), "kapatılamaz");
            c = C(s, "PUT", "/api/SalesOrder/" + SiparisNo, N("lines", new object[] { DegisenSatir(SiparisA, Malzeme, 12m, 100m) }, "closeLines", new object[] { SiparisB, 99999 }));
            Icerir(Hata(c), "bu siparişte yok");
            c = C(s, "PUT", "/api/SalesOrder/" + SiparisNo, N("lines", new object[] { DegisenSatir(SiparisA, Malzeme, 12m, 100m), DegisenSatir(SiparisB, Malzeme, 5m, 20m) }, "closeLines", new object[] { SiparisB }));
            Icerir(Hata(c), "hem kapatılacak");
            Esit(0, GuncelleSayisi(s), "reddedilen gönderim Logo'ya gitmez");
        }

        // Zaman aşımından sonra aynı gövde yeniden gelirse ilk gönderimin eklediği satır bilinmez; kapatılmaz, aynı satır ikinci kez eklenmez.
        static void T_4172_4_satis_siparisi_ayni_gonderim_iki_kez_ikincisi_ret()
        {
            var s = DegisiklikLogosu();
            var govde = N("lines", new object[]
            {
                DegisenSatir(SiparisA, Malzeme, 10m, 100m), DegisenSatir(SiparisB, Malzeme, 5m, 20m), DegisenSatir(null, Malzeme, 4m, 50m),
            });
            Dogru(Basari(C(s, "PUT", "/api/SalesOrder/" + SiparisNo, govde)), "ilk gönderim");
            var sayi = Fisi(s, SiparisNo).Satirlar.Count;
            var once = GuncelleSayisi(s);
            var c = C(s, "PUT", "/api/SalesOrder/" + SiparisNo, govde);
            Dogru(!Basari(c), "yinelenen gönderim");
            Icerir(Hata(c), "gövdede yok");
            Esit(sayi, Fisi(s, SiparisNo).Satirlar.Count, "satır sayısı aynı");
            Esit(once, GuncelleSayisi(s), "ikinci gönderim Logo'ya gitmez");
        }

        static void T_4172_4_satis_siparisinde_sevkli_satir_degisirse_ret()
        {
            var s = DegisiklikLogosu();
            var c = C(s, "PUT", "/api/SalesOrder/" + SiparisNo, N("lines", new object[]
            {
                DegisenSatir(SiparisA, Malzeme, 10m, 100m), DegisenSatir(SiparisB, Malzeme, 5m, 20m), DegisenSatir(SiparisSevkli, Malzeme, 3m, 30m),
            }));
            Dogru(!Basari(c), "sevkli satır değişmez");
            Icerir(Hata(c), "sevk edilmiş");
            c = C(s, "PUT", "/api/SalesOrder/" + SiparisNo, N("currencyCode", 1, "rate", 30m, "lines", new object[] { DegisenSatir(SiparisA, Malzeme, 10m, 100m) }));
            Icerir(Hata(c), "Döviz");
            Esit(0, GuncelleSayisi(s), "reddedilen gönderim Logo'ya gitmez");
        }

        static void T_4172_4_satis_siparisi_iptali_sevkliyse_ret_degilse_geri_okunur()
        {
            var s = DegisiklikLogosu();
            var c = C(s, "POST", "/api/SalesOrder/" + SiparisNo + "/cancel", "{}");
            Dogru(!Basari(c), "sevkli sipariş iptal edilmez");
            Icerir(Hata(c), "kalan satırları kapatın");
            s.SatisSevkleri.Clear();
            Dogru(Basari(C(s, "POST", "/api/SalesOrder/" + SiparisNo + "/cancel", "{}")), "iptal");
            Esit(true, Fisi(s, SiparisNo).Iptal, "CANCELLED");
            Esit(3, Fisi(s, SiparisNo).Satirlar.Count, "iptal silme değil");
            var once = GuncelleSayisi(s);
            Dogru(Basari(C(s, "POST", "/api/SalesOrder/" + SiparisNo + "/cancel", "{}")), "yinelenen iptal");
            Esit(once, GuncelleSayisi(s), "yinelenen iptal Logo'ya gitmez");
            Dogru(!Basari(C(s, "PUT", "/api/SalesOrder/" + SiparisNo, N("lines", new object[0]))), "iptal sipariş değişmez");
        }

        static void T_4172_4_iptal_geri_okumada_gorunmezse_dogrulama_hatasi()
        {
            var s = DegisiklikLogosu();
            s.SatisSevkleri.Clear();
            s.IptalGeriOkunmaz = true;
            var c = C(s, "POST", "/api/SalesOrder/" + SiparisNo + "/cancel", "{}");
            Dogru(!Basari(c), "geri okuma tutmadı");
            Icerir(Hata(c), "SQL doğrulaması tutmadı");
        }

        static void T_4172_4_silme_yollari_404_ve_sorgu_yalniz_select()
        {
            var s = DegisiklikLogosu();
            Esit(404, C(s, "DELETE", "/api/SalesOffer/" + TeklifNo, null).Durum, "teklif silinmez");
            Esit(404, C(s, "DELETE", "/api/SalesOrder/" + SiparisNo, null).Durum, "sipariş silinmez");
            Esit(404, C(s, "GET", "/api/SalesOrder/" + SiparisNo + "/cancel", null).Durum, "iptal yalnız POST");
            Esit(0, GuncelleSayisi(s), "Logo'ya gitmez");
            var q = new Sorgular(1, 1).SatisSiparisiRefIle();
            Sorgular.YalnizOkuma(q);
            Icerir(q, "@ref");
            Icermez(q, "'");
        }
    }
}
