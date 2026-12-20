using System;
using System.Collections.Generic;
using System.Linq;

namespace LogoYardimcisi
{
    // 4172-6 belge içeriği: yalnız GET, tür sabit listeden, türün TRCODE'ları sorguda sabit.
    public static partial class Testler
    {
        static void T_4172_6_talep_icerigi_baslik_ve_satirlarla_doner()
        {
            var s = Logo();
            var r = Ref(Talep(s, "TLP-ORN-20", 1));
            s.TalepProjeleri[r] = "ORN-PRJ-07";
            s.TalepAcanlar[r] = "ORN.KULLANICI";
            var c = C(s, "GET", "/api/Document/talep/" + r, null);
            Esit(200, c.Durum, "okundu");
            Esit("talep", Z(c)["type"], "tür");
            Esit("TLP-ORN-20", Z(c)["number"], "no");
            Esit("ORN-PRJ-07", Z(c)["projectCode"], "proje");
            Esit("ORN.KULLANICI", Z(c)["createdBy"], "talep eden (4540)");
            Esit(null, Z(c)["netTotal"], "talepte tutar yok");
            var x = (Dictionary<string, object>)Dizi(c, "lines")[0];
            Esit(Malzeme, x["code"], "satır kodu");
            Esit(0m, Convert.ToDecimal(x["meetAmount"]), "karşılanan");
            Esit(null, x["description"], "açıklamasız satır");
        }

        // 4552: talep satırının açıklaması "description" ile döner; sorgu açıklamalı ve açıklamasız (LINEEXP yoksa) iki biçimde salt SELECT'tir.
        static void T_4552_talep_satiri_aciklamasi_doner()
        {
            var s = Logo();
            var r = Ref(Talep(s, "TLP-ORN-21", 1));
            s.Fisler.First(f => f.Ref == r).Satirlar[0].Aciklama = "ORN satir notu";
            var c = C(s, "GET", "/api/Document/talep/" + r, null);
            Esit(200, c.Durum, "okundu");
            var x = (Dictionary<string, object>)Dizi(c, "lines")[0];
            Esit("ORN satir notu", x["description"], "satır açıklaması");
            var q = new Sorgular(7, 3);
            Icerir(q.BelgeTalepSatirlari, "L.LINEEXP FROM LG_007_03_DEMANDLINE L");
            Icerir(q.BelgeTalepSatirlariAciklamasiz, "NULL FROM LG_007_03_DEMANDLINE L");
            Dogru(!q.BelgeTalepSatirlariAciklamasiz.Contains("LINEEXP"), "açıklamasız sorgu LINEEXP okumaz");
        }

        // 4540 (1): sistem veritabanı yazılırsa talep başlığı fişi açan kullanıcının adını o veritabanından okur; yazılmazsa başka veritabanına dokunmaz.
        // Ad SQL metnine girer: yalnız harf, rakam ve alt çizgi kabul edilir.
        static void T_4540_talep_eden_sistem_veritabani_ayariyla_okunur()
        {
            var temel = "port=4190\nanahtar=0123456789abcdef0123\nlogo_kullanici=x\nfirma_no=1\ndonem_no=1\nsql_baglanti=x";
            Esit(null, Ayar.Coz(temel).SistemVeritabani, "varsayılan yok");
            Esit("ORN_LOGODB", Ayar.Coz(temel + "\nsistem_veritabani=ORN_LOGODB").SistemVeritabani, "ad");
            foreach (var bozuk in new[] { "ORN;DROP", "ORN]x", "ORN DB", "ORN.dbo" })
            {
                var reddedildi = false;
                try { Ayar.Coz(temel + "\nsistem_veritabani=" + bozuk); }
                catch (GecersizIstek) { reddedildi = true; }
                Dogru(reddedildi, "bozuk sistem veritabanı adı kabul edildi: " + bozuk);
            }
            var q = new Sorgular(1, 1);
            Dogru(q.BelgeTalepBasligi.IndexOf("L_CAPIUSER", StringComparison.Ordinal) < 0, "ayarsız sorgu sistem veritabanına dokunmaz");
            q.SistemVeritabani = "ORN_LOGODB";
            Dogru(q.BelgeTalepBasligi.IndexOf("[ORN_LOGODB].dbo.L_CAPIUSER U ON U.NR = H.CAPIBLOCK_CREATEDBY", StringComparison.Ordinal) > 0, "ayarlı sorgu kullanıcıyı okur");
            Sorgular.YalnizOkuma(q.BelgeTalepBasligi);
        }

        static void T_4172_6_irsaliye_ve_fatura_tutarlariyla_doner_olmayan_404()
        {
            var s = Logo();
            var b = new BelgeIcerigi();
            b.Tur = "fatura";
            b.Ref = 7001;
            b.No = "FAT-ORN-1";
            b.CariKod = Satici;
            b.Brut = 100m;
            b.Iskonto = 10m;
            b.Kdv = 18m;
            b.Net = 108m;
            var x = new BelgeIcerikSatiri();
            x.Ref = 7002;
            x.Kod = Malzeme;
            x.Miktar = 2;
            x.Fiyat = 50m;
            x.Tutar = 100m;
            x.SiparisNo = "SP-ORN-1";
            b.Satirlar.Add(x);
            s.Icerikler.Add(b);
            var c = C(s, "GET", "/api/Document/fatura/7001", null);
            Esit(200, c.Durum, "fatura");
            Esit(108m, Convert.ToDecimal(Z(c)["netTotal"]), "net");
            Esit(10m, Convert.ToDecimal(Z(c)["totalDiscounts"]), "iskonto");
            Esit("SP-ORN-1", ((Dictionary<string, object>)Dizi(c, "lines")[0])["orderNo"], "sipariş bağı");
            Esit(404, C(s, "GET", "/api/Document/irsaliye/7001", null).Durum, "fatura kaydı irsaliye diye okunmaz");
            Esit(404, C(s, "GET", "/api/Document/fatura/7999", null).Durum, "olmayan");
        }

        static void T_4464_siparis_ve_teklif_satiri_doviz_fiyati_doner_fatura_satiri_dondurmez()
        {
            var s = Logo();
            var b = new BelgeIcerigi();
            b.Tur = "teklif";
            b.Ref = 7201;
            b.No = "ORN-TKL-1";
            var x = new BelgeIcerikSatiri();
            x.Ref = 7202;
            x.Kod = Malzeme;
            x.Miktar = 4;
            x.Fiyat = 455.25m;
            x.DovizFiyati = 12.5m;
            x.DovizTuru = 20;
            x.SatirKuru = 36.42m;
            b.Satirlar.Add(x);
            s.Icerikler.Add(b);
            var r = (Dictionary<string, object>)Dizi(C(s, "GET", "/api/Document/teklif/7201", null), "lines")[0];
            Esit(455.25m, Convert.ToDecimal(r["price"]), "PRICE (TL) aynen");
            Esit(12.5m, Convert.ToDecimal(r["currencyPrice"]), "PRPRICE");
            Esit(20, Convert.ToInt32(r["currencyType"]), "PRCURR");
            Esit(36.42m, Convert.ToDecimal(r["lineRate"]), "satır TRRATE");
            var q = new Sorgular(7, 3);
            Icerir(q.BelgeSiparisSatirlari, "L.PRPRICE, L.PRCURR, L.TRRATE FROM LG_007_03_ORFLINE L");
            Icerir(q.BelgeTeklifSatirlari, "L.PRPRICE, L.PRCURR, L.TRRATE FROM LG_007_PURCHOFFERLN L");
            Icermez(q.BelgeFaturaSatirlari, "PRPRICE");
            Icermez(q.BelgeTalepSatirlari, "PRPRICE");
        }

        static int SecimSutunu(string sql)
        {
            var bas = sql.IndexOf("SELECT ", StringComparison.Ordinal) + 7;
            return sql.Substring(bas, sql.IndexOf(" FROM ", StringComparison.Ordinal) - bas).Split(',').Length;
        }

        static void T_4464_satir_sorgulari_okuyucunun_bekledigi_sutun_sayisinda()
        {
            var q = new Sorgular(7, 3);
            foreach (var sql in new[] { q.BelgeSiparisSatirlari, q.BelgeTeklifSatirlari, q.BelgeIrsaliyeSatirlari, q.BelgeFaturaSatirlari })
                Esit(15, SecimSutunu(sql), "belge içeriği satırı 15 sütun (s[0]..s[14]): " + sql);
            foreach (var sql in new[] { q.BelgeTalepSatirlari, q.BelgeTalepSatirlariAciklamasiz })
                Esit(16, SecimSutunu(sql), "talep satırı 16 sütun (s[15] açıklama, 4552): " + sql);
            Esit(17, SecimSutunu(new Sorgular(1, 1).SatisSiparisiSatirlari()), "satış siparişi satırı 17 sütun (s[0]..s[16], 4635 D1 STATUS)");
        }

        static void T_4172_6_yalniz_get_ve_bilinen_tur()
        {
            var s = Logo();
            Esit(400, C(s, "GET", "/api/Document/malzeme-fisi/12", null).Durum, "bilinmeyen tür");
            Esit(404, C(s, "POST", "/api/Document/fatura/12", N()).Durum, "POST yok");
            Esit(404, C(s, "PUT", "/api/Document/fatura/12", N()).Durum, "PUT yok");
            Esit(404, C(s, "DELETE", "/api/Document/fatura/12", null).Durum, "DELETE yok");
        }

        static void T_4172_6_sorgular_yalniz_select_ve_tur_kodlari_sabit()
        {
            var q = new Sorgular(7, 3);
            foreach (var m in q.BelgeIcerigiSorgulari()) Sorgular.YalnizOkuma(m);
            Icerir(q.BelgeIrsaliyeBasligi, "FROM LG_007_03_STFICHE F");
            Icerir(q.BelgeIrsaliyeBasligi, "F.TRCODE IN (" + Sorgular.IrsaliyeTurleri + ")");
            Icerir(q.BelgeFaturaBasligi, "FROM LG_007_03_INVOICE V");
            Icerir(q.BelgeFaturaBasligi, "V.TRCODE IN (7, 8, 1, 2, 3, 6)");
            Icerir(q.BelgeFaturaSatirlari, "L.INVOICEREF = @ref");
            Icerir(q.BelgeIrsaliyeSatirlari, "L.STFICHEREF = @ref");
            Icerir(q.BelgeTalepSatirlari, "LG_007_03_DEMANDLINE L");
            Icerir(q.BelgeFaturaBasligi, "LG_007_PAYPLANS PP ON PP.LOGICALREF = V.PAYDEFREF");
            Icermez(q.BelgeFaturaBasligi, "@tr");
            Icerir(q.BelgeSatisSiparisiBasligi, "FROM LG_007_03_ORFICHE O");
            Icerir(q.BelgeSatisSiparisiBasligi, "O.TRCODE = 1");
            Icerir(q.BelgeSatinAlmaSiparisiBasligi, "O.TRCODE = 2");
            Icerir(q.BelgeSiparisSatirlari, "LG_007_03_ORFLINE L");
            Icerir(q.BelgeTeklifBasligi, "FROM LG_007_PURCHOFFER O");
            Icerir(q.BelgeTeklifBasligi, "O.TRCODE = 1");
            Icerir(q.BelgeTeklifSatirlari, "LG_007_PURCHOFFERLN L");
        }

        static void T_4172_6_siparis_ve_teklif_turleri_okunur()
        {
            var s = Logo();
            foreach (var tur in new[] { "satis-siparisi", "satin-alma-siparisi", "teklif" })
            {
                var b = new BelgeIcerigi();
                b.Tur = tur;
                b.Ref = 7100 + Array.IndexOf(Islemler.IcerikTurleri, tur);
                b.No = "ORN-" + tur;
                b.Net = 50m;
                s.Icerikler.Add(b);
                var c = C(s, "GET", "/api/Document/" + tur + "/" + b.Ref, null);
                Esit(200, c.Durum, tur);
                Esit(tur, Z(c)["type"], "tür");
                Esit(404, C(s, "GET", "/api/Document/" + tur + "/1", null).Durum, tur + " olmayan");
            }
        }
    }
}
