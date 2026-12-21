using System;
using System.Collections.Generic;
using System.Linq;

namespace LogoYardimcisi
{
    // 4667: talep fişinde hizmet satırı (LINE_TYPE 4, alınan hizmet kartı). Yazmadan önce Logo'da türü 4 olan ve hizmet kartına denk gelen
    // talep satırı aranır; yazdıktan sonra tür ve kart kaydı (ITEMREF) geri okunur. Talep okumaları satır türüyle kod ve adı doğru karttan alır.
    public static partial class Testler
    {
        const string Hizmet = "HZM-1";

        // Logo'da elle açılmış (CORE dışı) hizmetli talep: türü 4, kaydı alınan hizmet kartı.
        static void LogodaHizmetliTalepVar(SahteLogo s)
        {
            var f = new SahteLogo.Fis();
            f.Ref = 98001;
            f.Nesne = Nesne.TalepFisi;
            f.No = "TLP-ORN-ELLE";
            var x = new SahteLogo.Satir();
            x.Ref = 98002;
            x.Tur = Islemler.TalepHizmetSatiri;
            x.Kod = Hizmet;
            x.KartRef = HizmetRef(s);
            x.Miktar = 1;
            x.Ust = f;
            f.Satirlar.Add(x);
            s.Fisler.Add(f);
        }

        static int HizmetRef(SahteLogo s) { return s.Hizmetler.First(h => h.Item1.Kod == Hizmet && h.Item2 == 1).Item1.Ref; }

        static Cevap HizmetliTalep(SahteLogo s, string no)
        {
            return C(s, "POST", "/api/DemandFiche/AddRich", N("number", no, "date", "06.10.2026", "logoStatus", 1, "lines", new[]
            {
                N("itemCode", Malzeme, "amount", 6, "unitCode", "ADET", "lineType", 0),
                N("itemCode", Hizmet, "amount", 2, "unitCode", "ADET", "lineType", 4),
            }));
        }

        static void T_4667_hizmet_satiri_tur_4_ve_alinan_hizmet_kartiyla_yazilir_karisik_satirlar_tek_fiste()
        {
            var s = Logo();
            LogodaHizmetliTalepVar(s);
            var c = HizmetliTalep(s, "TLP-ORN-H1");
            Dogru(Basari(c), Json.Yaz(c.Govde));
            Esit(2, Satirlar(c, "fiche").Count, "iki satır tek fişte");
            Icerir(s.SonXml, "<ITEM_CODE>" + Hizmet + "</ITEM_CODE>");
            Icerir(s.SonXml, "<LINE_TYPE>4</LINE_TYPE>");
            Icerir(s.SonXml, "<LINE_TYPE>0</LINE_TYPE>");
            var f = s.Fisler.Single(x => x.No == "TLP-ORN-H1");
            Esit(0, f.Satirlar[0].Tur, "malzeme satırı");
            Esit(s.MalzemeRef(Malzeme), f.Satirlar[0].KartRef, "malzeme kartı");
            Esit(4, f.Satirlar[1].Tur, "hizmet satırı");
            Esit(HizmetRef(s), f.Satirlar[1].KartRef, "alınan hizmet kartı");
        }

        // Kabul 5: aynı kodlu malzeme ve hizmet kartı varsa her satır kendi türünün kartıyla yazılır ve denetlenir.
        static void T_4667_ayni_kodlu_malzeme_ve_hizmet_karti_varsa_satir_kendi_turunun_kartini_kullanir()
        {
            var s = Logo();
            s.KartEkle(Hizmet);
            LogodaHizmetliTalepVar(s);
            var c = HizmetliTalep(s, "TLP-ORN-H2");
            Dogru(Basari(c), Json.Yaz(c.Govde));
            var f = s.Fisler.Single(x => x.No == "TLP-ORN-H2");
            Esit(HizmetRef(s), f.Satirlar[1].KartRef, "hizmet satırı hizmet kartında");
            Dogru(f.Satirlar[1].KartRef != s.MalzemeRef(Hizmet), "aynı kodlu malzeme kartı kullanılmadı");
            // Satır türü yazılmayan eski gövde malzemedir: hizmet kodu malzeme kartında aranır.
            var eski = C(s, "POST", "/api/DemandFiche/AddRich", N("number", "TLP-ORN-H2B", "date", "06.10.2026", "logoStatus", 1,
                "lines", new[] { N("itemCode", "HZM-YOK", "amount", 1, "unitCode", "ADET") }));
            Icerir(Hata(eski), "malzeme HZM-YOK Logo'da yok");
        }

        static void T_4667_logoda_tur_4_hizmet_satiri_yoksa_yazilmaz_gorulen_turler_iletide()
        {
            var s = Logo();
            Talep(s, "TLP-ORN-H3A", 1);
            s.TalepSatirTurleriEk.Add(2);
            var once = s.Cagrilar.Count;
            var c = HizmetliTalep(s, "TLP-ORN-H3");
            Dogru(!Basari(c), "yazılmadı");
            Icerir(Hata(c), "hizmet türünde (4) ve bir hizmet kartına denk gelen satır bulunamadı (görülen türler: 0, 2)");
            Dogru(!s.Fisler.Any(x => x.No == "TLP-ORN-H3"), "Logo'da fiş yok");
            Dogru(!s.Cagrilar.Skip(once).Any(x => x.StartsWith("XmlEkle")), "Logo'ya yazma çağrısı yok");
            // Türü 4 ama kaydı hizmet kartı olmayan satır örnek sayılmaz.
            var f = s.Fisler.Single(x => x.No == "TLP-ORN-H3A");
            f.Satirlar[0].Tur = 4;
            Dogru(!Basari(HizmetliTalep(s, "TLP-ORN-H3")), "hizmet kartına denk gelmeyen tür 4 yetmez");
            // Sütun yoksa tür okunamadı denir.
            s.TalepTuruSutunuYok = true;
            Icerir(Hata(HizmetliTalep(s, "TLP-ORN-H3")), "talep satırı türü okunamadı");
            // Hizmetsiz talep bu denetime takılmaz.
            Dogru(Basari(Talep(s, "TLP-ORN-H3C", 1)), "malzemeli talep yazılır");
        }

        static void T_4667_yazma_sonrasi_tur_ya_da_kart_tutmazsa_basari_donmez_kayit_no_iletide()
        {
            var s = Logo();
            LogodaHizmetliTalepVar(s);
            s.TalepTuruYokSayilir = true;
            var c = HizmetliTalep(s, "TLP-ORN-H4");
            Dogru(!Basari(c), "doğrulama tutmadı");
            var h = Hata(c);
            Icerir(h, "SQL doğrulaması tutmadı");
            Icerir(h, "satır 2 LINETYPE");
            Icerir(h, "satır 2 ITEMREF");
            Icerir(h, s.Fisler.Single(x => x.No == "TLP-ORN-H4").Ref.ToString());
            Dogru(s.Fisler.Any(x => x.No == "TLP-ORN-H4"), "yardımcı Logo fişini silmez");
        }

        static void T_4667_tur_gecersizse_400_ve_logoya_gidilmez()
        {
            var s = Logo();
            LogodaHizmetliTalepVar(s);
            var c = C(s, "POST", "/api/DemandFiche/AddRich", N("number", "TLP-ORN-H5", "date", "06.10.2026", "logoStatus", 1,
                "lines", new[] { N("itemCode", Malzeme, "amount", 1, "unitCode", "ADET", "lineType", 2) }));
            Esit(400, c.Durum, "yalnız 0 ve 4");
            var yok = C(s, "POST", "/api/DemandFiche/AddRich", N("number", "TLP-ORN-H5", "date", "06.10.2026", "logoStatus", 1,
                "lines", new[] { N("itemCode", "HZM-YOK", "amount", 1, "unitCode", "ADET", "lineType", 4) }));
            Icerir(Hata(yok), "hizmet HZM-YOK Logo'da yok");
            Dogru(!s.Fisler.Any(x => x.No == "TLP-ORN-H5"), "Logo'da fiş yok");
        }

        static void T_4667_guncellemede_yeni_hizmet_satiri_ayni_denetimden_gecer()
        {
            var s = Logo();
            var t = Talep(s, "TLP-ORN-H6", 1);
            var kayit = Ref(t);
            var satir = Satirlar(t, "fiche")[0];
            var govde = TalepGovdesi(kayit, "TLP-ORN-H6", N("logicalRef", satir, "itemCode", Malzeme, "amount", 6),
                N("itemCode", Hizmet, "amount", 1, "unitCode", "ADET", "lineType", 4));
            var engel = C(s, "POST", "/api/DemandFiche/UpdateRich", govde);
            Icerir(Hata(engel), "hizmet türünde (4)");
            Esit(0, s.TalepGuncellemeSayisi, "Logo'ya gidilmedi");
            LogodaHizmetliTalepVar(s);
            var c = C(s, "POST", "/api/DemandFiche/UpdateRich", govde);
            Dogru(Basari(c), Json.Yaz(c.Govde));
            Esit(4, s.SonYeniSatirlar[0].Deger("LINE_TYPE"), "yeni satır türü");
            var f = s.Fisler.First(x => x.Ref == kayit);
            Esit(HizmetRef(s), f.Satirlar[1].KartRef, "hizmet kartı");
            var bul = C(s, "GET", "/api/DemandFiche/find/TLP-ORN-H6", null);
            var satirlar = Dizi(bul, "lines");
            Esit(0, ((Dictionary<string, object>)satirlar[0])["lineType"], "bulmada malzeme türü");
            Esit(4, ((Dictionary<string, object>)satirlar[1])["lineType"], "bulmada hizmet türü");
            s.TalepTuruYokSayilir = true;
            var t2 = Talep(s, "TLP-ORN-H7", 1);
            var bozuk = C(s, "POST", "/api/DemandFiche/UpdateRich", TalepGovdesi(Ref(t2), "TLP-ORN-H7",
                N("logicalRef", Satirlar(t2, "fiche")[0], "itemCode", Malzeme, "amount", 6), N("itemCode", Hizmet, "amount", 1, "unitCode", "ADET", "lineType", 4)));
            Icerir(Hata(bozuk), "satır 1 LINETYPE");
        }

        static void T_4667_hizmet_satiri_denetim_ucu_bulunan_ve_gorulen_turleri_doner()
        {
            var s = Logo();
            Talep(s, "TLP-ORN-H8", 1);
            var c = C(s, "GET", "/api/DemandFiche/serviceLineCheck", null);
            Esit(200, c.Durum, "uç var");
            Esit(false, Z(c)["found"], "yok");
            Esit(1, ((object[])Z(c)["seenTypes"]).Length, "tek tür");
            LogodaHizmetliTalepVar(s);
            var v = C(s, "GET", "/api/DemandFiche/serviceLineCheck", null);
            Esit(true, Z(v)["found"], "bulundu");
            Esit("0,4", string.Join(",", ((object[])Z(v)["seenTypes"]).Select(x => x.ToString()).ToArray()), "türler sıralı");
            Esit(404, C(s, "POST", "/api/DemandFiche/serviceLineCheck", null).Durum, "yalnız GET");
            s.Cagrilar.Clear();
            C(s, "GET", "/api/DemandFiche/serviceLineCheck", null);
            Dogru(!s.Cagrilar.Any(x => x.StartsWith("XmlEkle") || x.StartsWith("AlanlaEkle")), "denetim Logo'ya yazmaz");
        }

        // Kabul 11: talep içeriği satır türüyle; hizmette kod ve ad SRVCARD'dan, tür okunamazsa başlıkta lineTypeKnown false.
        static void T_4667_talep_icerigi_satir_turunu_ve_tur_okundu_isaretini_doner()
        {
            var s = Logo();
            LogodaHizmetliTalepVar(s);
            var r = Ref(HizmetliTalep(s, "TLP-ORN-H9"));
            var c = C(s, "GET", "/api/Document/talep/" + r, null);
            Esit(true, Z(c)["lineTypeKnown"], "tür okundu");
            var satirlar = Dizi(c, "lines");
            Esit(0, ((Dictionary<string, object>)satirlar[0])["lineType"], "malzeme");
            Esit(4, ((Dictionary<string, object>)satirlar[1])["lineType"], "hizmet");
            Esit(Hizmet, ((Dictionary<string, object>)satirlar[1])["code"], "hizmet kodu");
            s.TalepTuruSutunuYok = true;
            var e = C(s, "GET", "/api/Document/talep/" + r, null);
            Esit(false, Z(e)["lineTypeKnown"], "tür okunamadı");
            Esit(null, ((Dictionary<string, object>)Dizi(e, "lines")[1])["lineType"], "tür boş, 0 sayılmaz");
        }

        static void T_4667_talep_okumalari_turle_ve_salt_select()
        {
            var q = new Sorgular(7, 3);
            foreach (var m in q.TalepHizmetSorgulari())
            {
                Sorgular.YalnizOkuma(m);
                Icerir(m, "LG_007_03_DEMANDLINE");
            }
            Icerir(q.TalepHizmetSatiri, "INNER JOIN LG_007_SRVCARD S ON S.LOGICALREF = L.ITEMREF WHERE L.LINETYPE = 4");
            Icermez(q.TalepSatirKartlariTursuz, "LINETYPE");
            Icerir(q.TalepFisiSatirlari, "LG_007_SRVCARD");
            Icerir(q.TalepFisiSatirlari, "L.LINETYPE");
            Icermez(q.TalepFisiSatirlariTursuz, "LINETYPE");
            Icerir(q.BelgeTalepSatirlariTurlu, "CASE WHEN L.LINETYPE = 4 THEN S.CODE ELSE I.CODE END");
            Icerir(q.BelgeTalepSatirlariTurlu, "LEFT JOIN LG_007_SRVCARD S ON S.LOGICALREF = L.ITEMREF AND L.LINETYPE = 4");
            Icerir(q.BelgeTalepSatirlariTurluAciklamasiz, "NULL FROM LG_007_03_DEMANDLINE L");
            Icermez(q.BelgeTalepSatirlari, "LINETYPE");
            Esit(4, q.BelgeTalepSatirSiralari.Length, "türlü iki, türsüz iki deneme");
            Esit(q.BelgeTalepSatirlariTurlu, q.BelgeTalepSatirSiralari[0], "önce türlü");
            Dogru(Sorgular.TalepHizmetDogrulanmadi.Length > 0, "ölçülmemiş alanlar listede");
        }
    }
}
