using System;
using System.Collections.Generic;

namespace LogoYardimcisi
{
    // 4172-2: seçim listeleri ve kur uçları (sahte Logo, saat sabit).
    public static partial class Testler
    {
        static Dictionary<string, string> EkSorgu(params string[] ad_deger)
        {
            var d = new Dictionary<string, string>();
            for (var i = 0; i + 1 < ad_deger.Length; i += 2) d[ad_deger[i]] = ad_deger[i + 1];
            return d;
        }

        static Dictionary<string, object> EkNesne(object o) { return (Dictionary<string, object>)o; }
        static List<object> EkListe(object o) { return (List<object>)o; }

        static SahteLogo SozlukLogosu()
        {
            var l = new SahteLogo();
            var p = new OdemePlaniKaydi { Ref = 5, Kod = "ORN-30G", Ad = "ORN 30 gün", Aktif = 0, IsGunu = 0 };
            p.Satirlar.Add(new OdemePlaniSatirKaydi { Sira = 1, GunSonra = 30, KesinTarih = new DateTime(2026, 12, 31) });
            l.SahteOdemePlanlari.Add(p);
            l.SahteMasrafMerkezleri.Add(new MasrafMerkeziKaydi { Ref = 3, Kod = "ORN-MM1", Ad = "ORN Merkez", OzelKod = "ORN-OK", Aktif = 1 });
            l.SahteDovizler.Add(new DovizKaydi { Firma = 0, Tur = 1, Kod = "USD", Ad = "ORN ortak", Kullanimda = 0 });
            l.SahteDovizler.Add(new DovizKaydi { Firma = 7, Tur = 1, Kod = "USD", Ad = "ORN firma", Kullanimda = 1 });
            l.SahteDovizler.Add(new DovizKaydi { Firma = 0, Tur = 20, Kod = "EUR", Ad = "ORN avro", Kullanimda = 1 });
            l.SahteKurlar.Add(new KurKaydi { DovizTuru = 1, Tarih = new DateTime(2026, 12, 1), Kurlar = new decimal?[] { 34.1m, 34.2m, null, 34.15m } });
            l.SahteKurlar.Add(new KurKaydi { DovizTuru = 1, Tarih = new DateTime(2026, 12, 2), Kurlar = new decimal?[] { 34.3m, 34.4m, 0m, 34.35m } });
            l.SahteKurlar.Add(new KurKaydi { DovizTuru = 1, Tarih = new DateTime(2026, 12, 4), Kurlar = new decimal?[] { 99m, 99m, 99m, 99m } });
            l.SahteProjeler.Add(new ProjeListeKaydi { Ref = 10, Kod = "ORN-P1", Ad = "ORN proje bir", Aktif = 0 });
            l.SahteProjeler.Add(new ProjeListeKaydi { Ref = 11, Kod = "ORN-P2", Ad = "ORN proje iki", Aktif = 1 });
            return l;
        }

        static Islemler SozlukIslemleri(SahteLogo l)
        {
            return new Islemler(l, l, TestAyari(), () => new DateTime(2026, 12, 3, 9, 0, 0, DateTimeKind.Utc));
        }

        static void T_4172_2_odeme_plani_satirlariyla_gelir()
        {
            var c = SozlukIslemleri(SozlukLogosu()).Isle("GET", "/api/Lookup/payplans", EkSorgu(), null);
            Esit(200, c.Durum, "durum");
            var p = EkNesne(EkListe(c.Govde)[0]);
            Esit("ORN-30G", p["code"], "kod");
            Esit(0, p["active"], "ACTIVE olduğu gibi");
            var s = EkNesne(EkListe(p["lines"])[0]);
            Esit(30, s["afterDays"], "gün sonra");
            Esit("2026-12-31", s["absDate"], "kesin tarih gün metni");
        }

        static void T_4172_2_masraf_merkezi_ve_proje_sayfasi()
        {
            var isl = SozlukIslemleri(SozlukLogosu());
            var m = EkNesne(EkListe(isl.Isle("GET", "/api/Lookup/costcenters", EkSorgu(), null).Govde)[0]);
            Esit("ORN-MM1", m["code"], "masraf merkezi kodu");
            Esit("ORN-OK", m["specode"], "özel kod");
            var p = EkNesne(isl.Isle("GET", "/api/Project/list", EkSorgu("since", "10"), null).Govde);
            Esit(1, EkListe(p["projects"]).Count, "since sonrasındakiler");
            Esit("ORN-P2", EkNesne(EkListe(p["projects"])[0])["code"], "ikinci proje");
            Esit(null, p["next"], "son sayfa");
            var q = EkNesne(isl.Isle("GET", "/api/Project/list", EkSorgu("q", "bir"), null).Govde);
            Esit(1, EkListe(q["projects"]).Count, "metin süzer");
            Esit(400, isl.Isle("GET", "/api/Project/list", EkSorgu("since", "x"), null).Durum, "since tam sayı");
        }

        static void T_4172_2_doviz_firma_satiri_ortaktan_once_gelir()
        {
            var l = EkListe(SozlukIslemleri(SozlukLogosu()).Isle("GET", "/api/Lookup/currencies", EkSorgu(), null).Govde);
            Esit(2, l.Count, "tür başına tek satır");
            Esit("ORN firma", EkNesne(l[0])["name"], "firma satırı geçerli");
            Esit(1, EkNesne(l[0])["inUse"], "kullanımda bayrağı olduğu gibi");
        }

        static void T_4172_2_kur_tarihe_kadarki_son_satir_metinle()
        {
            var logo = SozlukLogosu();
            var isl = SozlukIslemleri(logo);
            var l = EkListe(isl.Isle("GET", "/api/Lookup/exchangeRates", EkSorgu("date", "2026-12-03"), null).Govde);
            Esit(1, l.Count, "tek tür");
            var k = EkNesne(l[0]);
            Esit("2026-12-02", k["date"], "tarihten sonraki kur gelmez");
            var r = EkListe(k["rates"]);
            Esit("34.3", r[0], "RATES1 metin");
            Esit("34.35", r[3], "RATES4 metin");
            Esit(400, isl.Isle("GET", "/api/Lookup/exchangeRates", EkSorgu("date", "03.12.2026"), null).Durum, "tarih biçimi");
            isl.Isle("GET", "/api/Lookup/exchangeRates", EkSorgu(), null);
            Esit(new DateTime(2026, 12, 3), logo.SonKurTarihi, "tarih yoksa yardımcının bugünü (saat sabit)");
        }

        static void T_4172_2_yalniz_get_ve_yalniz_select()
        {
            var isl = SozlukIslemleri(SozlukLogosu());
            foreach (var yol in new[] { "/api/Lookup/payplans", "/api/Lookup/costcenters", "/api/Lookup/currencies", "/api/Lookup/exchangeRates", "/api/Project/list" })
            {
                Esit(404, isl.Isle("POST", yol, EkSorgu(), "{}").Durum, "POST " + yol);
                Esit(404, isl.Isle("DELETE", yol, EkSorgu(), null).Durum, "DELETE " + yol);
            }
            var q = new Sorgular(7, 3);
            foreach (var m in new[] { q.OdemePlanlariSorgusu, q.OdemePlaniSatirlariSorgusu, q.MasrafMerkezleriSorgusu, Sorgular.DovizlerSorgusu, Sorgular.KurlarSorgusu, q.ProjelerSorgusu })
            {
                Sorgular.YalnizOkuma(m);
                Icermez(m, "'%");
            }
            Icerir(q.OdemePlanlariSorgusu, "FROM LG_007_PAYPLANS");
            Icerir(q.OdemePlaniSatirlariSorgusu, "FROM LG_007_PAYLINES");
            Icerir(q.MasrafMerkezleriSorgusu, "FROM LG_007_EMCENTER");
            Icerir(q.ProjelerSorgusu, "FROM LG_007_PROJECT WHERE LOGICALREF > @son");
            Icerir(Sorgular.DovizlerSorgusu, "FIRMNR IN (0, @firma)");
            Icerir(Sorgular.KurlarSorgusu, "X.DATE_ <= @tarih");
        }
    }
}
