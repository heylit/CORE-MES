using System;
using System.Collections.Generic;
using System.Linq;

namespace LogoYardimcisi
{
    // 4172-3 talep fişi: bulma, liste, güncelleme, durum. Saat Isl()'de sabittir.
    public static partial class Testler
    {
        static Dictionary<string, object> TalepGovdesi(int kayit, string no, params Dictionary<string, object>[] satirlar)
        {
            return N("logicalRef", kayit, "number", no, "lines", satirlar);
        }

        static Dictionary<string, object> Cevaptaki(Cevap c, string ad) { return (Dictionary<string, object>)Z(c)[ad]; }

        static object[] Dizi(Cevap c, string ad) { return (object[])Z(c)[ad]; }

        static void T_4172_3_talep_numarayla_bulunur_satirlar_kayit_sirasiyla_doner()
        {
            var s = Logo();
            var r = Ref(Talep(s, "TLP-ORN-1", 1));
            var c = C(s, "GET", "/api/DemandFiche/find/TLP-ORN-1", null);
            Esit(200, c.Durum, "bulundu");
            Esit(r, (int)Z(c)["logicalRef"], "kayıt");
            Esit(1, (int)Z(c)["status"], "durum");
            var satirlar = Dizi(c, "lines");
            Esit(1, satirlar.Length, "satır");
            var x = (Dictionary<string, object>)satirlar[0];
            Esit(1, (int)x["lineNo"], "lineNo AddRich cevabındaki gibi 1'den");
            Esit(Malzeme, x["itemCode"], "kod");
            Esit(true, Z(c)["found"], "bulundu işareti");
            var yok = C(s, "GET", "/api/DemandFiche/find/TLP-ORN-YOK", null);
            Esit(200, yok.Durum, "olmayan numara 200: eski yardımcının 404'üyle karışmaz");
            Esit(false, Z(yok)["found"], "bulunamadı");
        }

        static void T_4172_3_ayni_numarada_iki_talep_varsa_bulma_ve_durum_durur()
        {
            var s = Logo();
            Talep(s, "TLP-ORN-2", 1);
            var ikinci = new SahteLogo.Fis();
            ikinci.Ref = 99001;
            ikinci.Nesne = Nesne.TalepFisi;
            ikinci.No = "TLP-ORN-2";
            s.Fisler.Add(ikinci);
            Esit(409, C(s, "GET", "/api/DemandFiche/find/TLP-ORN-2", null).Durum, "iki kayıt 409");
            var d = C(s, "POST", "/api/DemandFiche/TLP-ORN-2/status", N("status", 0));
            Dogru(!Basari(d), "iki kayıtta durum yazılmaz");
            Esit(0, s.TalepGuncellemeSayisi, "Logo'ya gidilmedi");
        }

        static void T_4172_3_talep_listesi_imlecle_sayfalanir_ve_satir_toplamini_tasir()
        {
            var s = Logo();
            var r1 = Ref(Talep(s, "TLP-ORN-3", 1));
            var r2 = Ref(Talep(s, "TLP-ORN-4", 0));
            var c = C(s, "GET", "/api/DemandFiche/list", null, new Dictionary<string, string> { { "from", "2026-01-01" } });
            Esit(200, c.Durum, "liste");
            var veri = Dizi(c, "data");
            Esit(2, veri.Length, "iki talep");
            var ilk = (Dictionary<string, object>)veri[0];
            Esit(r1, (int)ilk["logicalRef"], "kayıt sırası");
            Esit(1, (int)ilk["lineCount"], "satır sayısı");
            Esit(6m, Convert.ToDecimal(ilk["totalAmount"]), "toplam miktar");
            Esit(null, Z(c)["next"], "sayfa dolmadı");
            var sonraki = C(s, "GET", "/api/DemandFiche/list", null, new Dictionary<string, string> { { "from", "2026-01-01" }, { "since", r1.ToString() } });
            Esit(r2, (int)((Dictionary<string, object>)Dizi(sonraki, "data")[0])["logicalRef"], "imleçten sonrası");
            Esit(400, C(s, "GET", "/api/DemandFiche/list", null).Durum, "from zorunlu");
        }

        static void T_4172_3_guncelleme_miktari_yazar_yeni_satir_ekler_ve_sql_ile_geri_okur()
        {
            var s = Logo();
            var t = Talep(s, "TLP-ORN-5", 1);
            var kayit = Ref(t);
            var satir = Satirlar(t, "fiche")[0];
            var c = C(s, "POST", "/api/DemandFiche/UpdateRich", TalepGovdesi(kayit, "TLP-ORN-5",
                N("logicalRef", satir, "itemCode", Malzeme, "amount", 9, "procureDate", "25.10.2026"),
                N("itemCode", "TMI-ERP-TEST-002", "amount", 4, "unitCode", "ADET")));
            Dogru(Basari(c), Json.Yaz(c.Govde));
            Esit(2, Satirlar(c, "fiche").Count, "geri okunan satırlar cevapta");
            Esit(9m, s.SonGuncellenenSatirlar[satir].Deger(Islemler.TalepMiktarAlani), "miktar yazıldı");
            Esit(1, s.SonYeniSatirlar[0].Deger(Islemler.TalepDurumAlani), "yeni satır fişin durumuyla");
            var f = s.Fisler.First(x => x.Ref == kayit);
            Esit(9m, f.Satirlar[0].Miktar, "Logo'da miktar");
            Esit(2, f.Satirlar.Count, "Logo'da satır sayısı");
        }

        static void T_4172_3_karsilanmis_satir_degismez_ve_logoya_gidilmez()
        {
            var s = Logo();
            var t = Talep(s, "TLP-ORN-6", 1);
            var kayit = Ref(t);
            var satir = Satirlar(t, "fiche")[0];
            s.Fisler.First(x => x.Ref == kayit).Satirlar[0].Karsilanan = 2;
            var c = C(s, "POST", "/api/DemandFiche/UpdateRich", TalepGovdesi(kayit, "TLP-ORN-6", N("logicalRef", satir, "itemCode", Malzeme, "amount", 9)));
            Icerir(Hata(c), "karşılanmış");
            Esit(0, s.TalepGuncellemeSayisi, "Logo'ya gidilmedi");
            // Aynı miktarla karşılanmış satır geçer; yanına yeni satır eklenebilir.
            var y = C(s, "POST", "/api/DemandFiche/UpdateRich", TalepGovdesi(kayit, "TLP-ORN-6", N("logicalRef", satir, "itemCode", Malzeme, "amount", 6),
                N("itemCode", "TMI-ERP-TEST-002", "amount", 1, "unitCode", "ADET")));
            Dogru(Basari(y), Json.Yaz(y.Govde));
            Dogru(!s.SonGuncellenenSatirlar.ContainsKey(satir), "karşılanmış satıra alan yazılmadı");
        }

        static void T_4172_3_govdede_olmayan_satir_silinmez_ve_malzeme_degismez()
        {
            var s = Logo();
            var t = Talep(s, "TLP-ORN-7", 1);
            var kayit = Ref(t);
            var satir = Satirlar(t, "fiche")[0];
            var eksik = C(s, "POST", "/api/DemandFiche/UpdateRich", TalepGovdesi(kayit, "TLP-ORN-7", N("itemCode", "TMI-ERP-TEST-002", "amount", 1, "unitCode", "ADET")));
            Icerir(Hata(eksik), "silinmez");
            var kod = C(s, "POST", "/api/DemandFiche/UpdateRich", TalepGovdesi(kayit, "TLP-ORN-7", N("logicalRef", satir, "itemCode", "TMI-ERP-TEST-002", "amount", 6)));
            Icerir(Hata(kod), "malzemesi değiştirilmez");
            var no = C(s, "POST", "/api/DemandFiche/UpdateRich", TalepGovdesi(kayit, "TLP-BASKA", N("logicalRef", satir, "itemCode", Malzeme, "amount", 6)));
            Icerir(Hata(no), "uyuşmuyor");
            var yok = C(s, "POST", "/api/DemandFiche/UpdateRich", TalepGovdesi(kayit, "TLP-ORN-7", N("logicalRef", satir, "itemCode", Malzeme, "amount", 6),
                N("itemCode", "YOK-KOD", "amount", 1, "unitCode", "ADET")));
            Icerir(Hata(yok), "Logo'da yok");
            Esit(0, s.TalepGuncellemeSayisi, "hiçbiri Logo'ya gitmedi");
        }

        static void T_4172_3_geri_okuma_tutmazsa_basari_donmez()
        {
            var s = Logo();
            var t = Talep(s, "TLP-ORN-8", 1);
            var kayit = Ref(t);
            var satir = Satirlar(t, "fiche")[0];
            s.TalepYazilmasin = true;
            var c = C(s, "POST", "/api/DemandFiche/UpdateRich", TalepGovdesi(kayit, "TLP-ORN-8", N("logicalRef", satir, "itemCode", Malzeme, "amount", 9)));
            Dogru(!Basari(c), "doğrulama tutmadı");
            Icerir(Hata(c), "SQL doğrulaması tutmadı");
            var d = C(s, "POST", "/api/DemandFiche/TLP-ORN-8/status", N("status", 0));
            Icerir(Hata(d), "SQL doğrulaması tutmadı");
        }

        static void T_4172_3_durum_baslik_ve_satirlara_yazilir_olculmemis_deger_reddedilir()
        {
            var s = Logo();
            var kayit = Ref(Talep(s, "TLP-ORN-9", 0));
            var c = C(s, "POST", "/api/DemandFiche/TLP-ORN-9/status", N("status", 1));
            Dogru(Basari(c), Json.Yaz(c.Govde));
            var f = s.Fisler.First(x => x.Ref == kayit);
            Esit(1, f.Durum, "başlık");
            Esit(1, f.Satirlar[0].Durum, "satır");
            Esit(400, C(s, "POST", "/api/DemandFiche/TLP-ORN-9/status", N("status", 3)).Durum, "ölçülmemiş değer");
            var once = s.TalepGuncellemeSayisi;
            Dogru(Basari(C(s, "POST", "/api/DemandFiche/TLP-ORN-9/status", N("status", 1))), "aynı durum başarı");
            Esit(once, s.TalepGuncellemeSayisi, "aynı durumda Logo'ya gidilmez");
            f.Satirlar[0].Karsilanan = 1;
            Icerir(Hata(C(s, "POST", "/api/DemandFiche/TLP-ORN-9/status", N("status", 0))), "öneriye döndürülmez");
        }

        static void T_4172_3_talep_sorgulari_yalniz_select_ve_donem_tablosu()
        {
            var q = new Sorgular(7, 3);
            foreach (var m in q.TalepSorgulari())
            {
                Sorgular.YalnizOkuma(m);
                Icerir(m, "LG_007_03_DEMAND");
            }
            Icerir(q.TalepFisiSatirlari, "LG_007_03_DEMANDLINE L LEFT JOIN LG_007_ITEMS I ON I.LOGICALREF = L.ITEMREF");
            Icerir(q.TalepNumarayla, "SELECT TOP 2 ");
            Icerir(q.TalepBasliklari, "H.LOGICALREF > @son AND H.DATE_ >= @baslangic ORDER BY H.LOGICALREF");
            Dogru(Sorgular.TalepDogrulanmadi.Length > 0, "ölçülmemiş alanlar listede");
        }
    }
}
