using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text.RegularExpressions;

namespace LogoYardimcisi
{
    // TMI'nin logo modülü (sunucu/moduller/logo/kopru.ts) bu uçları çağırır; yollar ve JSON adları o dosyadaki sözleşmedir.
    // Her yazma: önce SQL ile ön denetim (kayıt zaten var mı, kod var mı), sonra Logo Objects ile yazma, sonra SQL ile doğrulama.
    // "Post true" yetmez (rehber §12): doğrulama tutmazsa cevap success:false olur ve Logo kaydının numarası iletide yazar.
    public sealed partial class Islemler
    {
        public const int StokKoduEnCok = 24;
        public const int FisNoEnCok = 16;
        public const int MalKabulEnCok = 500;
        // 3345 a: irsaliye sayfası başlık sayısıdır (satırlarıyla birlikte gelir).
        public const int IrsaliyeSayfasi = 100;
        // 2116 ve 2118 okumaları: sayfa başına kart sayısı ve arama sonucu sınırı.
        public const int KartSayfasi = 500;
        public const int CariAramaEnCok = 20;
        public const int CariAramaEnAz = 3;
        // 3360 a: belge araması en çok 50 belge, belge başına en çok 5 eşleşen satır; varsayılan son 365 gün, en çok 3650.
        public const int BelgeAramaEnCok = 50, BelgeSatirEnCok = 5, BelgeGunVarsayilan = 365, BelgeGunEnCok = 3650;
        // 2961-D4: hareket sayfası ve son alış satırı sayısı.
        public const int HareketSayfasi = 500;
        public const int SonAlisEnCok = 10;
        public const int HareketGeriSayfasi = 20;
        // 4 (sabit kıymet) DEPREC_TYPE, REVAL_FLAG ister; değerleri ölçülmedi, gönderilmez.
        static readonly int[] KartTurleri = { 1, 10, 11, 12, 13 };
        const string OzelKod = "TMI";
        const string TalepKullanicisi = "TMI";

        readonly ILogoYazici yaz;
        readonly ILogoOkuma oku;
        readonly Ayar ayar;
        readonly Func<DateTime> saat;

        public Islemler(ILogoYazici yaz, ILogoOkuma oku, Ayar ayar, Func<DateTime> saat)
        {
            this.yaz = yaz;
            this.oku = oku;
            this.ayar = ayar;
            this.saat = saat;
            EkYollariKur();
        }

        static readonly Regex MalzemeVarMi = new Regex("^/api/Material/exists/([^/]+)$");
        static readonly Regex MalzemeOkumasi = new Regex("^/api/Material/([^/]+)/(movements|lastPurchases)$");
        static readonly Regex CariBul = new Regex("^/api/Arp/find/([^/]+)$");
        static readonly Regex ProjeVarMi = new Regex("^/api/Project/exists/([^/]+)$");
        static readonly Regex CariKarti = new Regex("^/api/Arp/card/([^/]+)$");
        static readonly Regex HizmetVarMi = new Regex("^/api/(Purchase|Sales)Service/exists/([^/]+)$");
        static readonly Regex HizmetYaz = new Regex("^/api/(Purchase|Sales)Service/(AddRich|UpdateRich)$");
        static readonly Regex SiparisBul = new Regex("^/api/PurchaseOrder/find/([^/]+)$");
        static readonly Regex SiparisAlt = new Regex("^/api/PurchaseOrder/([^/]+)/(lines|invoices|cancel|close|content)$");
        static readonly Regex KarsilamaSiparis = new Regex("^/api/DemandFiche/peg/byOrder/([0-9]+)$");
        static readonly Regex SatisMusterisi = new Regex("^/api/SalesOffer/customer/([^/]+)$");
        static readonly Regex TeklifOku = new Regex("^/api/SalesOffer/([0-9]+)$");
        static readonly Regex TekliftenSiparis = new Regex("^/api/SalesOffer/([0-9]+)/toOrder$");
        const string FisTurAdlari = "Consumption|ProductionEntry|Scrap|WarehouseTransfer|CountSurplus|CountShortage";
        static readonly Regex MalzemeFisiYaz = new Regex("^/api/MaterialSlip/Add(" + FisTurAdlari + ")$");
        static readonly Regex MalzemeFisiBul = new Regex("^/api/MaterialSlip/(" + FisTurAdlari + ")/find/([^/]+)$");
        static readonly Regex KartPasifi = new Regex("^/api/(Material|PurchaseService|SalesService)/([^/]+)/deactivate$");
        static readonly Regex MalzemeFisiKayit = new Regex("^/api/MaterialSlip/(" + FisTurAdlari + ")/([^/]+)$");
        // Uç adı -> STFICHE TRCODE; gerçek Logo'da denenmedi (kurulum/logo-yardimcisi.md). 11, 25, 50, 51 için TMI'de gönderim ayarı kapalı gelir.
        static readonly Dictionary<string, int> FisTrcode = new Dictionary<string, int>
        {
            { "Consumption", 12 }, { "ProductionEntry", 13 }, { "Scrap", 11 }, { "WarehouseTransfer", 25 }, { "CountSurplus", 50 }, { "CountShortage", 51 },
        };
        const int AmbarFisi = 25;

        public static int FisTrcodeAl(string ucAdi)
        {
            return FisTrcode[ucAdi];
        }

        // Oturum açılamadıysa istek Logo'ya gitmemiştir (503); çağrı sırasında koptuysa ya da beklenmeyen hata olduysa sonuç bilinmez (500).
        // Beklenmeyen hatanın iletisi (SQL sunucu adı taşıyabilir) cevaba girmez, yalnız günlüğe tür adıyla yazılır.
        public Cevap Isle(string yontem, string yol, Dictionary<string, string> sorgu, string govde)
        {
            try { return Yonlendir(yontem, yol, sorgu, govde); }
            catch (GecersizIstek e) { return Cevap.Hata(400, e.Message); }
            catch (LogoBaglanamadi e) { return Cevap.Baglanamadi(e); }
            catch (LogoOturumKoptu e)
            {
                Gunluk.Yaz("Logo oturumu koptu: " + (e.InnerException == null ? "" : e.InnerException.GetType().Name));
                return Cevap.Hata(500, e.Message);
            }
            catch (Exception e)
            {
                Gunluk.Yaz(yontem + " " + yol + " beklenmeyen hata: " + e.GetType().Name + ": " + e.Message);
                return Cevap.Hata(500, "Yardımcıda beklenmeyen hata (" + e.GetType().Name + "); işlendiği bilinmiyor, yardımcı günlüğüne bakın.");
            }
        }

        // 3314: hangi kaynaktan derlendiği; CORE paketteki kaynağın özetiyle karşılaştırır. Logo'ya gitmez.
        static Cevap SurumBilgisi()
        {
            var g = new Dictionary<string, object>();
            g["kaynakOzeti"] = Surum.KaynakOzeti;
            g["derlemeZamani"] = Surum.DerlemeZamani;
            return new Cevap(200, g);
        }

        // 3698: salt okunur oturum denemesi. Açık oturumda yalnız sürümü sorar; kapalıysa bir kez bağlanır ya da bekleme süresindeyse son hatayı
        // ve kalan süreyi döner (503, makine okunur neden gövdesi). Logo'ya yazmaz.
        Cevap OturumKontrolu()
        {
            var g = new Dictionary<string, object>();
            g["oturum"] = "acik";
            g["logoSurumu"] = yaz.OturumDene();
            return new Cevap(200, g);
        }

        Cevap Yonlendir(string yontem, string yol, Dictionary<string, string> sorgu, string govde)
        {
            Match m;
            if (yontem == "GET")
            {
                if ((m = MalzemeVarMi.Match(yol)).Success) return MalzemeVarMiOku(Coz(m, 1));
                if (yol == "/api/version") return SurumBilgisi();
                if (yol == "/api/session/check") return OturumKontrolu();
                if (yol == "/api/Material/codes") return new Cevap(200, new List<object>(oku.MalzemeKodlari()));
                if (yol == "/api/Material/purchases") return TopluAlisFiyatlari(sorgu);
                if (yol == "/api/Material/list") return MalzemeListesi(sorgu);
                if ((m = MalzemeOkumasi.Match(yol)).Success)
                    return m.Groups[2].Value == "movements" ? MalzemeHareketleri(Coz(m, 1), sorgu) : SonAlisFiyatlari(Coz(m, 1));
                if (yol == "/api/Stock/totals") return StokToplamlari(sorgu);
                if (yol == "/api/Material/usage") return MalzemeKullanimlari(sorgu);
                if (yol == "/api/Material/search") return MalzemeAra(sorgu);
                if (yol == "/api/Arp/search") return CariAra(sorgu);
                if (yol == "/api/Document/search") return BelgeAra(sorgu);
                if ((m = CariKarti.Match(yol)).Success) return CariOku(Coz(m, 1));
                if (yol == "/api/Lookup/unitsets") return BirimSetleri();
                if (yol == "/api/Lookup/warehouses") return Ambarlar();
                if (yol == "/api/Arp/list") return Cariler();
                if (yol == "/api/Arp/crmCodes") return CrmCarileri();
                if ((m = CariBul.Match(yol)).Success) return Bul(oku.CariRef(Coz(m, 1)), "Arp not found");
                if ((m = ProjeVarMi.Match(yol)).Success) return ProjeVarMiOku(Coz(m, 1));
                if ((m = HizmetVarMi.Match(yol)).Success) return HizmetVarMiOku(m.Groups[1].Value == "Purchase", Coz(m, 2));
                if (yol == "/api/PurchaseOrder/receipts") return MalKabul(sorgu);
                if (yol == "/api/Dispatch/list") return IrsaliyeListesi(sorgu);
                if (yol == "/api/Dispatch/refs") return IrsaliyeRefleri(sorgu);
                if (yol == "/api/Invoice/list") return FaturaListesi(sorgu);
                if (yol == "/api/Invoice/changed") return DegisenFaturalar(sorgu);
                if (yol == "/api/Arp/movements") return CariHareketleri(sorgu);
                if ((m = SiparisBul.Match(yol)).Success)
                {
                    var s = oku.Siparis(Coz(m, 1), 2);
                    return Bul(s == null ? 0 : s.Ref, "Order not found");
                }
                if ((m = SiparisAlt.Match(yol)).Success && m.Groups[2].Value == "lines") return SiparisSatirlari(Coz(m, 1));
                if (m.Success && m.Groups[2].Value == "invoices") return Faturalar(Coz(m, 1));
                if (m.Success && m.Groups[2].Value == "content") return SiparisIcerigiOku(Coz(m, 1));
                if ((m = KarsilamaSiparis.Match(yol)).Success) return KarsilamalariOku(RefCoz(m));
                if ((m = SatisMusterisi.Match(yol)).Success) return SatisMusterisiOku(Coz(m, 1));
                if ((m = TeklifOku.Match(yol)).Success) return TeklifSatirlari(RefCoz(m));
                if ((m = MalzemeFisiBul.Match(yol)).Success)
                {
                    var f = oku.MalzemeFisi(Coz(m, 2), FisTuru(m));
                    return Bul(f == null ? 0 : f.Ref, "Slip not found");
                }
            }
            else if (yontem == "POST")
            {
                if (yol == "/api/Material/AddRich") return MalzemeEkle(Json.Nesne(govde));
                if (yol == "/api/Material/UpdateRich") return MalzemeGuncelle(Json.Nesne(govde));
                if ((m = HizmetYaz.Match(yol)).Success)
                {
                    var alinan = m.Groups[1].Value == "Purchase";
                    return m.Groups[2].Value == "AddRich" ? HizmetEkle(alinan, Json.Nesne(govde)) : HizmetGuncelle(alinan, Json.Nesne(govde));
                }
                if (yol == "/api/Project/AddRich") return ProjeEkle(Json.Nesne(govde));
                if (yol == "/api/PurchaseOrder/AddRich") return SiparisEkle(Json.Nesne(govde));
                if (yol == "/api/PurchaseOrder/UpdateRich") return SiparisGuncelle(Json.Nesne(govde));
                if ((m = SiparisAlt.Match(yol)).Success && m.Groups[2].Value == "cancel") return SiparisIptal(Coz(m, 1));
                if (m.Success && m.Groups[2].Value == "close") return SiparisKapat(Coz(m, 1), Json.Nesne(govde));
                if (yol == "/api/DemandFiche/AddRich") return TalepEkle(Json.Nesne(govde));
                if (yol == "/api/DemandFiche/peg") return KarsilamaEkle(Json.Nesne(govde));
                if (yol == "/api/SalesOffer/AddRich") return TeklifEkle(Json.Nesne(govde));
                if ((m = TekliftenSiparis.Match(yol)).Success) return SatisSiparisiAc(RefCoz(m), Json.Nesne(govde));
                if (yol == "/api/SalesOrder/AddRich") return TeklifsizSatisSiparisiEkle(Json.Nesne(govde));
                if ((m = MalzemeFisiYaz.Match(yol)).Success) return MalzemeFisiEkle(FisTuru(m), Json.Nesne(govde));
                if ((m = KartPasifi.Match(yol)).Success) return KartPasifeAl(m.Groups[1].Value, m.Groups[2].Value, Json.Nesne(govde));
            }
            else if (yontem == "DELETE")
            {
                if ((m = KarsilamaSiparis.Match(yol)).Success) return KarsilamalariKaldir(RefCoz(m));
                if ((m = MalzemeFisiKayit.Match(yol)).Success) return MalzemeFisiSil(FisTuru(m), Coz(m, 2));
            }
            // 4172: dilim uçları (EkDilimler.cs) DELETE almaz; silme yolları 404 kalır.
            if (yontem != "DELETE")
                foreach (var ek in ekYollar)
                {
                    var c = ek(yontem, yol, sorgu, govde);
                    if (c != null) return c;
                }
            return Cevap.Hata(404, "Not found");
        }

        static string Coz(Match m, int grup)
        {
            string d;
            try { d = Uri.UnescapeDataString(m.Groups[grup].Value); }
            catch (Exception) { throw new GecersizIstek("Yol çözülemedi."); }
            if (d.Trim() == "") throw new GecersizIstek("Yolda boş değer.");
            return d;
        }

        static int RefCoz(Match m)
        {
            int r;
            if (!int.TryParse(m.Groups[1].Value, NumberStyles.None, CultureInfo.InvariantCulture, out r) || r <= 0) throw new GecersizIstek("Kayıt numarası geçersiz.");
            return r;
        }

        static int FisTuru(Match m)
        {
            return FisTrcode[m.Groups[1].Value];
        }

        static Cevap Bul(int kayit, string yokIletisi)
        {
            return kayit > 0 ? Cevap.Basari(kayit) : Cevap.Hata(404, yokIletisi);
        }

        static Cevap DogrulamaTutmadi(string belge, int kayit, List<string> farklar)
        {
            return Cevap.Ret(belge + " Logo'ya yazıldı (logicalRef " + kayit + ") ama SQL doğrulaması tutmadı: " + string.Join("; ", farklar.ToArray())
                + ". Kaydı Logo'da denetleyin.");
        }

        static void Esit(List<string> farklar, string ad, object beklenen, object okunan)
        {
            if (!Equals(beklenen, okunan)) farklar.Add(ad + " beklenen '" + beklenen + "', Logo'da '" + okunan + "'");
        }

        static string Kod(Dictionary<string, object> d, string ad, int enCok)
        {
            var k = Json.Metin(d, ad, true);
            if (k.Length > enCok) throw new GecersizIstek(ad + " en çok " + enCok + " karakter olmalı.");
            return k;
        }

        // 3315: belge başlığının proje kodu (isteğe bağlı). CORE yalnız Logo'da açılmış projenin kodunu gönderir; varlığını Logo denetler.
        static string ProjeKoduOku(Dictionary<string, object> g)
        {
            var p = Json.Metin(g, "projectCode", false);
            if (p != null && (p.Trim() == "" || p.Length > ProjeKoduEnCok)) throw new GecersizIstek("projectCode 1-" + ProjeKoduEnCok + " karakter olmalı.");
            return p;
        }

        static decimal Pozitif(Dictionary<string, object> d, string ad)
        {
            var s = Json.Sayi(d, ad, true).Value;
            if (s <= 0) throw new GecersizIstek(ad + " sıfırdan büyük olmalı.");
            return s;
        }

        static decimal? Negatifsiz(Dictionary<string, object> d, string ad, bool zorunlu)
        {
            var s = Json.Sayi(d, ad, zorunlu);
            if (s != null && s.Value < 0) throw new GecersizIstek(ad + " eksi olamaz.");
            return s;
        }

        static int Secenek(Dictionary<string, object> d, string ad, int[] izinli)
        {
            var s = Json.Tam(d, ad, true).Value;
            if (Array.IndexOf(izinli, s) < 0) throw new GecersizIstek(ad + " geçersiz.");
            return s;
        }

        static List<Dictionary<string, object>> Satirlar(Dictionary<string, object> d, string ad)
        {
            var l = Json.Liste(d, ad, true);
            if (l.Count == 0) throw new GecersizIstek(ad + " boş.");
            return l;
        }

        static object SatirListesi(List<int> refler)
        {
            var l = new List<object>();
            for (var i = 0; i < refler.Count; i++)
            {
                var s = new Dictionary<string, object>();
                s["logicalRef"] = refler[i];
                s["lineNo"] = i + 1;
                l.Add(s);
            }
            return l;
        }

        static object Kap(int kayit, string no, List<int> satirRefleri)
        {
            var k = new Dictionary<string, object>();
            k["logicalRef"] = kayit;
            if (no != null) k["number"] = no;
            k["lines"] = SatirListesi(satirRefleri);
            return k;
        }

        /* ---------------- Malzeme kartı (rehber §3) ---------------- */

        // Kart varsa Logo'daki adı da döner: TMI eşlemede ad farkını uyarır (2089). Ad yalnız okunur, değiştirilmez.
        Cevap MalzemeVarMiOku(string kod)
        {
            var k = oku.Malzeme(kod);
            return k == null ? Cevap.Basari(0) : Cevap.Basari(k.Ref, "name", k.Ad);
        }

        Cevap BirimSetleri()
        {
            var l = new List<object>();
            foreach (var b in oku.BirimSetleri())
            {
                var s = new Dictionary<string, object>();
                s["code"] = b.Kod;
                s["name"] = b.Ad;
                l.Add(s);
            }
            return new Cevap(200, l);
        }

        Cevap Ambarlar()
        {
            var l = new List<object>();
            foreach (var b in oku.Ambarlar())
            {
                var s = new Dictionary<string, object>();
                s["nr"] = b.Kod;
                s["name"] = b.Ad;
                l.Add(s);
            }
            return new Cevap(200, l);
        }

        static int Imlec(Dictionary<string, string> sorgu)
        {
            string m;
            var son = 0;
            if (sorgu.TryGetValue("since", out m) && m != "" && (!int.TryParse(m, NumberStyles.None, CultureInfo.InvariantCulture, out son)))
                throw new GecersizIstek("since tam sayı olmalı.");
            return son;
        }

        static int Once(Dictionary<string, string> sorgu)
        {
            string m;
            var once = 0;
            if (sorgu.TryGetValue("before", out m) && m != "" && (!int.TryParse(m, NumberStyles.None, CultureInfo.InvariantCulture, out once) || once == 0))
                throw new GecersizIstek("before pozitif tam sayı olmalı.");
            return once;
        }

        // Sayfa: { data, next }. next, sayfa doluysa son kartın kaydıdır (sonraki istek since=next); son sayfada null.
        static Dictionary<string, object> Sayfa(List<object> veri, int sonRef, bool dolu)
        {
            var z = new Dictionary<string, object>();
            z["data"] = veri;
            z["next"] = dolu ? (object)sonRef : null;
            return z;
        }

        Cevap MalzemeListesi(Dictionary<string, string> sorgu)
        {
            var kartlar = oku.MalzemeKartlari(Imlec(sorgu), KartSayfasi);
            var l = new List<object>();
            var son = 0;
            foreach (var k in kartlar)
            {
                l.Add(KartNesnesi(k));
                if (k.Ref > son) son = k.Ref;
            }
            return new Cevap(200, Sayfa(l, son, kartlar.Count >= KartSayfasi));
        }

        static Dictionary<string, object> KartNesnesi(MalzemeKaydi k)
        {
            var o = new Dictionary<string, object>();
            o["logicalRef"] = k.Ref;
            o["code"] = k.Kod;
            o["name"] = k.Ad;
            o["name3"] = k.Aciklama2;
            o["name4"] = k.Aciklama3;
            o["cardType"] = k.KartTuru;
            o["unitSetCode"] = k.BirimSeti;
            o["active"] = !k.Pasif;
            return o;
        }

        // 3080 a: tek kart canlı araması; cari aramasıyla aynı sınırlar (3-100 karakter, en çok 20 sonuç), kullanım dışı kart gelmez.
        Cevap MalzemeAra(Dictionary<string, string> sorgu)
        {
            string q;
            if (!sorgu.TryGetValue("q", out q) || q == null || q.Trim().Length < CariAramaEnAz)
                throw new GecersizIstek("q en az " + CariAramaEnAz + " karakter olmalı.");
            q = q.Trim();
            if (q.Length > 100) throw new GecersizIstek("q en çok 100 karakter olabilir.");
            var l = new List<object>();
            foreach (var k in oku.MalzemeAra(q, CariAramaEnCok)) l.Add(KartNesnesi(k));
            return new Cevap(200, l);
        }

        // Stok satırı olmayan kart dönmez; sayfa kart sayısıyla ölçülür, sonraki imleç sayfadaki en büyük kart kaydıdır.
        Cevap StokToplamlari(Dictionary<string, string> sorgu)
        {
            var since = Imlec(sorgu);
            var satirlar = oku.StokToplamlari(since, KartSayfasi);
            var kartlar = oku.MalzemeKartlari(since, KartSayfasi);
            var l = new List<object>();
            foreach (var x in satirlar)
            {
                var o = new Dictionary<string, object>();
                o["itemRef"] = x.MalzemeRef;
                o["itemCode"] = x.MalzemeKodu;
                o["warehouseNr"] = x.AmbarNo;
                o["onHand"] = x.Miktar;
                l.Add(o);
            }
            var son = 0;
            foreach (var k in kartlar) if (k.Ref > son) son = k.Ref;
            return new Cevap(200, Sayfa(l, son, kartlar.Count >= KartSayfasi));
        }

        // 3079 a: kart başına kullanım izi, malzeme listesiyle aynı sayfalama. Tarih gün olarak (yyyy-MM-dd), hareketsiz kartta null.
        Cevap MalzemeKullanimlari(Dictionary<string, string> sorgu)
        {
            var satirlar = oku.MalzemeKullanimlari(Imlec(sorgu), KartSayfasi);
            var l = new List<object>();
            var son = 0;
            foreach (var x in satirlar)
            {
                var o = new Dictionary<string, object>();
                o["itemRef"] = x.MalzemeRef;
                o["itemCode"] = x.MalzemeKodu;
                o["lastMovement"] = x.SonHareket.HasValue ? x.SonHareket.Value.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture) : null;
                o["openOrder"] = x.AcikSiparis;
                l.Add(o);
                if (x.MalzemeRef > son) son = x.MalzemeRef;
            }
            return new Cevap(200, Sayfa(l, son, satirlar.Count >= KartSayfasi));
        }

        // 2961-D4: malzeme hareketleri, kayıt sırasıyla sayfa sayfa. Kart yoksa 404.
        // 3204: order=desc ile en yeniden geriye HareketGeriSayfasi kadar; before verilirse ondan eskiler. Zarfta order "desc" döner
        // (eski yardımcı bu alanı göndermez; CORE ondan anlar). next, sayfa doluysa en eski kaydın numarasıdır (sonraki istek before=next).
        Cevap MalzemeHareketleri(string kod, Dictionary<string, string> sorgu)
        {
            string yon;
            var geriye = sorgu.TryGetValue("order", out yon) && yon == "desc";
            if (sorgu.TryGetValue("order", out yon) && yon != "" && yon != "asc" && yon != "desc") throw new GecersizIstek("order asc ya da desc olmalı.");
            var since = geriye ? 0 : Imlec(sorgu);
            var once = geriye ? Once(sorgu) : 0;
            var kart = oku.MalzemeRef(kod);
            if (kart == 0) return Cevap.Hata(404, "Material not found");
            var hareketler = geriye ? oku.MalzemeHareketleriGeriye(kart, once, HareketGeriSayfasi) : oku.MalzemeHareketleri(kart, since, HareketSayfasi);
            var l = new List<object>();
            var son = 0;
            foreach (var x in hareketler)
            {
                var o = new Dictionary<string, object>();
                o["logicalRef"] = x.Ref;
                o["date"] = x.Tarih.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
                o["trCode"] = x.FisTuru;
                o["ioCode"] = x.GirisCikis;
                o["ficheNo"] = x.FisNo;
                o["quantity"] = x.Miktar;
                o["warehouseNr"] = x.AmbarNo;
                o["unitCode"] = x.Birim;
                l.Add(o);
                if (geriye ? (son == 0 || x.Ref < son) : x.Ref > son) son = x.Ref;
            }
            if (!geriye) return new Cevap(200, Sayfa(l, son, hareketler.Count >= HareketSayfasi));
            var z = Sayfa(l, son, hareketler.Count >= HareketGeriSayfasi);
            z["order"] = "desc";
            return new Cevap(200, z);
        }

        // 2961-D4: en yeni alış faturası satırları (en çok SonAlisEnCok). Kart yoksa 404; alışı olmayan kart boş liste.
        Cevap SonAlisFiyatlari(string kod)
        {
            var kart = oku.MalzemeRef(kod);
            if (kart == 0) return Cevap.Hata(404, "Material not found");
            var l = new List<object>();
            foreach (var x in oku.SonAlisFiyatlari(kart, SonAlisEnCok))
            {
                var o = new Dictionary<string, object>();
                o["logicalRef"] = x.Ref;
                o["date"] = x.Tarih.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
                o["arpCode"] = x.CariKod;
                o["invoiceNo"] = x.FaturaNo;
                o["quantity"] = x.Miktar;
                o["unitCode"] = x.Birim;
                o["price"] = x.Fiyat;
                o["currencyType"] = x.DovizTuru;
                o["currencyPrice"] = x.DovizFiyati;
                l.Add(o);
            }
            return new Cevap(200, l);
        }

        // 3384-c: bütün kartların alış faturası satırları kayıt sırasıyla, KartSayfasi kadar; since ile sonrası. Zarf { firm, period, data, next }:
        // kayıt numarası dönem tablosunundur, CORE imleci firma ve dönemle tutar.
        Cevap TopluAlisFiyatlari(Dictionary<string, string> sorgu)
        {
            var satirlar = oku.TopluAlisFiyatlari(Imlec(sorgu), KartSayfasi);
            var l = new List<object>();
            var son = 0;
            foreach (var x in satirlar)
            {
                var o = new Dictionary<string, object>();
                o["logicalRef"] = x.Ref;
                o["itemCode"] = x.MalzemeKodu;
                o["date"] = x.Tarih.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
                o["arpCode"] = x.CariKod;
                o["invoiceNo"] = x.FaturaNo;
                o["quantity"] = x.Miktar;
                o["unitCode"] = x.Birim;
                o["price"] = x.Fiyat;
                o["currencyType"] = x.DovizTuru;
                o["currencyPrice"] = x.DovizFiyati;
                l.Add(o);
                if (x.Ref > son) son = x.Ref;
            }
            var z = Sayfa(l, son, satirlar.Count >= KartSayfasi);
            z["firm"] = ayar.FirmaNo;
            z["period"] = ayar.DonemNo;
            return new Cevap(200, z);
        }

        static Dictionary<string, object> CariNesnesi(CariKaydi c)
        {
            var o = new Dictionary<string, object>();
            o["logicalRef"] = c.Ref;
            o["code"] = c.Kod;
            o["name"] = c.Ad;
            o["cardType"] = c.KartTuru;
            o["taxNr"] = c.VergiNo;
            o["tckNo"] = c.TcNo;
            o["taxOffice"] = c.VergiDairesi;
            o["address1"] = c.Adres1;
            o["address2"] = c.Adres2;
            o["town"] = c.Ilce;
            o["city"] = c.Il;
            o["postCode"] = c.PostaKodu;
            o["phone"] = c.Telefon;
            o["email"] = c.EPosta;
            o["active"] = !c.Pasif;
            return o;
        }

        Cevap CariAra(Dictionary<string, string> sorgu)
        {
            string q;
            if (!sorgu.TryGetValue("q", out q) || q == null || q.Trim().Length < CariAramaEnAz)
                throw new GecersizIstek("q en az " + CariAramaEnAz + " karakter olmalı.");
            q = q.Trim();
            if (q.Length > 100) throw new GecersizIstek("q en çok 100 karakter olabilir.");
            var l = new List<object>();
            foreach (var c in oku.CariAra(q, CariAramaEnCok)) l.Add(CariNesnesi(c));
            return new Cevap(200, l);
        }

        // 3360 a: Logo'da belge araması; yalnız okur. type BelgeTurleri'nden biri, q 3-100 karakter, days geriye gün (projede yok sayılır).
        Cevap BelgeAra(Dictionary<string, string> sorgu)
        {
            string tur, q, gunMetni;
            if (!sorgu.TryGetValue("type", out tur) || Array.IndexOf(BelgeTurleri.Hepsi, tur) < 0)
                throw new GecersizIstek("type şunlardan biri olmalı: " + string.Join(", ", BelgeTurleri.Hepsi) + ".");
            if (!sorgu.TryGetValue("q", out q) || q == null || q.Trim().Length < CariAramaEnAz)
                throw new GecersizIstek("q en az " + CariAramaEnAz + " karakter olmalı.");
            q = q.Trim();
            if (q.Length > 100) throw new GecersizIstek("q en çok 100 karakter olabilir.");
            var gun = BelgeGunVarsayilan;
            if (sorgu.TryGetValue("days", out gunMetni) && (!int.TryParse(gunMetni, NumberStyles.None, CultureInfo.InvariantCulture, out gun) || gun < 1 || gun > BelgeGunEnCok))
                throw new GecersizIstek("days 1-" + BelgeGunEnCok + " olmalı.");
            var l = new List<object>();
            foreach (var b in oku.BelgeAra(tur, q, saat().Date.AddDays(-gun), BelgeAramaEnCok))
            {
                var o = new Dictionary<string, object>();
                o["logicalRef"] = b.Ref;
                o["number"] = b.No;
                o["docNumber"] = b.BelgeNo;
                o["date"] = b.Tarih.HasValue ? b.Tarih.Value.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture) : null;
                o["arpCode"] = b.CariKod;
                o["arpName"] = b.CariAd;
                o["projectCode"] = b.ProjeKod;
                o["projectName"] = b.ProjeAd;
                o["description"] = b.Aciklama;
                o["netTotal"] = b.NetToplam;
                o["currency"] = b.DovizTuru;
                o["cancelled"] = b.Iptal;
                var satirlar = new List<object>();
                for (var i = 0; i < b.Satirlar.Count && i < BelgeSatirEnCok; i++)
                {
                    var x = b.Satirlar[i];
                    var so = new Dictionary<string, object>();
                    so["logicalRef"] = x.Ref;
                    so["code"] = x.Kod;
                    so["name"] = x.Ad;
                    so["amount"] = x.Miktar;
                    so["unit"] = x.Birim;
                    so["description"] = x.Aciklama;
                    satirlar.Add(so);
                }
                o["matchedLines"] = satirlar;
                o["matchedLineCount"] = b.Satirlar.Count;
                l.Add(o);
            }
            return new Cevap(200, l);
        }

        Cevap CariOku(string kod)
        {
            var c = oku.Cari(kod);
            return c == null ? Cevap.Hata(404, "Arp not found") : new Cevap(200, CariNesnesi(c));
        }

        Cevap Cariler()
        {
            var l = new List<object>();
            foreach (var b in oku.Cariler())
            {
                var s = new Dictionary<string, object>();
                s["code"] = b.Kod;
                s["name"] = b.Ad;
                l.Add(s);
            }
            return new Cevap(200, l);
        }

        // 4764: CORE teklifte müşteri ararken CRM durumunu buradan saklar. count, listenin yolda kesilip kesilmediğini anlamak içindir.
        Cevap CrmCarileri()
        {
            var kodlar = oku.CrmCarileri();
            var o = new Dictionary<string, object>();
            o["codes"] = kodlar.ToArray();
            o["count"] = kodlar.Count;
            return new Cevap(200, o);
        }

        Cevap MalzemeEkle(Dictionary<string, object> g)
        {
            var kod = Kod(g, "code", StokKoduEnCok);
            var ad = Json.Metin(g, "name", true);
            var tur = Json.Tam(g, "cardType", true).Value;
            if (Array.IndexOf(KartTurleri, tur) < 0) throw new GecersizIstek("cardType 1, 10, 11, 12 ya da 13 olmalı (4 sabit kıymet ölçülmedi).");
            var birim = Json.Metin(g, "unitSetCode", true);
            var ozel = Json.Metin(g, "auxilCode", false) ?? OzelKod;
            var ad3 = Json.Metin(g, "name3", false);
            var ad4 = Json.Metin(g, "name4", false);
            var kdv = Negatifsiz(g, "vat", false);
            var satisKdv = Negatifsiz(g, "sellVat", false);
            // Açıklama 1'in Logo etiketi ölçülmedi (rehber yalnız NAME3 = Açıklama 2, NAME4 = Açıklama 3 diyor); tahminle yazılmaz.
            if (Json.Metin(g, "name2", false) != null)
                return Cevap.Ret("Açıklama 1'in Logo etiketi ölçülmedi; kart gönderilmedi. Ölçüm: logo-yardimcisi --olc malzeme <kod> (kurulum/logo-yardimcisi.md).");

            var varolan = oku.MalzemeRef(kod);
            if (varolan > 0) return Cevap.Ret("Bu kodla malzeme kartı zaten var (logicalRef " + varolan + ").");

            var x = new LogoXml("ITEMS", "ITEM");
            x.Alan("CARD_TYPE", tur).Alan("CODE", kod).Alan("NAME", ad).Alan("AUXIL_CODE", ozel);
            x.Alan("USEF_PURCHASING", 1).Alan("USEF_SALES", 1).Alan("USEF_MM", 1);
            if (kdv != null) x.Alan("VAT", kdv.Value);
            x.Alan("AUTOINCSL", 0).Alan("LOTS_DIVISIBLE", 0).Alan("DIST_LOT_UNITS", 0).Alan("COMB_LOT_UNITS", 0);
            x.Alan("UNITSET_CODE", birim);
            x.Ac("FACTORY_PARAMS").Ac("FACTORY_PARAM").Alan("INTERNAL_REFERENCE", 1).Alan("PROCURECLASS", 1).Kapat().Kapat();
            x.Bos("WH_PARAMS").Bos("CHARACTERISTICS").Bos("DOMINANT_CLASSES").Bos("UNITS").Bos("GL_LINKS").Bos("SUPPLIERS");
            if (satisKdv != null) x.Alan("SELVAT", satisKdv.Value);
            if (ad3 != null) x.Alan("NAME3", ad3);
            if (ad4 != null) x.Alan("NAME4", ad4);
            var h = yaz.XmlEkle(Nesne.Malzeme, "ITEMS", x.Bitir());
            if (h != null) return Cevap.Ret(h);

            var k = oku.Malzeme(kod);
            if (k == null) return Cevap.Hata(500, "Logo kaydı onayladı ama malzeme SQL'de bulunamadı; işlendiği bilinmiyor.");
            var f = new List<string>();
            Esit(f, "NAME", ad, k.Ad);
            Esit(f, "CARDTYPE", tur, k.KartTuru);
            Esit(f, "SPECODE", ozel, k.OzelKod);
            Esit(f, "UNITSET", birim, k.BirimSeti);
            Esit(f, "NAME3", ad3, k.Aciklama2);
            Esit(f, "NAME4", ad4, k.Aciklama3);
            return f.Count > 0 ? DogrulamaTutmadi("Malzeme kartı", k.Ref, f) : Cevap.Basari(k.Ref);
        }

        Cevap MalzemeGuncelle(Dictionary<string, object> g)
        {
            var kod = Kod(g, "code", StokKoduEnCok);
            var ad = Json.Metin(g, "name", true);
            // Açıklama 2-3 açmadaki gibi NAME3, NAME4'e; boş gelen alan Logo'da olduğu gibi kalır (yalnız dolu alan yazılır).
            var ad3 = Json.Metin(g, "name3", false);
            var ad4 = Json.Metin(g, "name4", false);
            if (Json.Metin(g, "name2", false) != null)
                return Cevap.Ret("Açıklama 1'in Logo etiketi ölçülmedi; kart güncellenmedi. Ölçüm: logo-yardimcisi --olc malzeme <kod> (kurulum/logo-yardimcisi.md).");
            var kayit = oku.MalzemeRef(kod);
            if (kayit == 0) return Cevap.Ret("Card not found");
            var alanlar = new AlanListesi().Ekle("NAME", ad);
            if (ad3 != null) alanlar.Ekle("NAME3", ad3);
            if (ad4 != null) alanlar.Ekle("NAME4", ad4);
            var h = yaz.Guncelle(Nesne.Malzeme, kayit, alanlar, new Dictionary<int, AlanListesi>(), new List<AlanListesi>());
            if (h != null) return Cevap.Ret(h);
            var k = oku.Malzeme(kod);
            var f = new List<string>();
            Esit(f, "NAME", ad, k == null ? null : k.Ad);
            if (ad3 != null) Esit(f, "NAME3", ad3, k == null ? null : k.Aciklama2);
            if (ad4 != null) Esit(f, "NAME4", ad4, k == null ? null : k.Aciklama3);
            return f.Count > 0 ? DogrulamaTutmadi("Malzeme kartı adı", kayit, f) : Cevap.Basari(kayit);
        }

        /* ---------------- Hizmet kartı (rehber §4) ---------------- */

        // SRVCARD.CARDTYPE: alınan 1, verilen 2 (TMI'nin HIZMET_KART_TURU'yla aynı; VARSAYIM, --deneme ile denetlenir).
        static int HizmetKartTuru(bool alinan)
        {
            return alinan ? 1 : 2;
        }

        Cevap HizmetVarMiOku(bool alinan, string kod)
        {
            var k = oku.Hizmet(kod, HizmetKartTuru(alinan));
            return Cevap.Basari(k == null ? 0 : k.Ref);
        }

        // 3315: proje kartı nesne numarası ölçülmeden proje uçları kapalıdır; sunucu 501'i "kurulum bekliyor" sayar.
        public const string ProjeKapali = "Proje kartı Logo'da ölçülmedi; ayar dosyasına proje_nesnesi yazılınca açılır (kurulum/logo-yardimcisi.md).";
        public const int ProjeKoduEnCok = 24;

        Cevap ProjeVarMiOku(string kod)
        {
            if (ayar.ProjeNesnesi == null) return Cevap.Hata(501, ProjeKapali);
            var p = oku.Proje(kod);
            return Cevap.Basari(p == null ? 0 : p.Ref);
        }

        Cevap ProjeEkle(Dictionary<string, object> g)
        {
            if (ayar.ProjeNesnesi == null) return Cevap.Hata(501, ProjeKapali);
            var kod = Kod(g, "code", ProjeKoduEnCok);
            var ad = Json.Metin(g, "name", true);
            var varolan = oku.Proje(kod);
            if (varolan != null) return Cevap.Ret("Bu kodla proje kartı zaten var (logicalRef " + varolan.Ref + ").");
            int yeniRef;
            var h = yaz.AlanlaEkle(ayar.ProjeNesnesi.Value, new AlanListesi().Ekle("CODE", kod).Ekle("NAME", ad), new List<AlanListesi>(), new AlanListesi(), out yeniRef);
            if (h != null) return Cevap.Ret(h);
            var k = oku.Proje(kod);
            if (k == null) return Cevap.Hata(500, "Logo kaydı onayladı ama proje kartı SQL'de bulunamadı; işlendiği bilinmiyor.");
            var f = new List<string>();
            Esit(f, "NAME", ad, k.Ad);
            return f.Count > 0 ? DogrulamaTutmadi("Proje kartı", k.Ref, f) : Cevap.Basari(k.Ref);
        }

        Cevap HizmetEkle(bool alinan, Dictionary<string, object> g)
        {
            var kod = Kod(g, "CODE", StokKoduEnCok);
            var ad = Json.Metin(g, "DESCRIPTION", true);
            var tur = Json.Tam(g, "CARD_TYPE", true).Value;
            if (tur != HizmetKartTuru(alinan)) throw new GecersizIstek("CARD_TYPE uçla uyuşmuyor.");
            var birim = Json.Metin(g, "UNITSET_CODE", true);
            var kdv = Negatifsiz(g, "VAT_PERC", false);
            var ozel = Json.Metin(g, "AUXIL_CODE", false) ?? OzelKod;
            var varolan = oku.Hizmet(kod, tur);
            if (varolan != null) return Cevap.Ret("Bu kodla hizmet kartı zaten var (logicalRef " + varolan.Ref + ").");

            var kok = alinan ? "PURCHASE_SERVICES" : "SALES_SERVICES";
            var x = new LogoXml(kok, "SERVICE");
            x.Alan("CODE", kod).Alan("DESCRIPTION", ad).Alan("CARD_TYPE", tur).Alan("UNITSET_CODE", birim);
            if (kdv != null) x.Alan("VAT_PERC", kdv.Value);
            x.Alan("AUXIL_CODE", ozel);
            var h = yaz.XmlEkle(alinan ? Nesne.AlinanHizmet : Nesne.VerilenHizmet, kok, x.Bitir());
            if (h != null) return Cevap.Ret(h);

            var k = oku.Hizmet(kod, tur);
            if (k == null) return Cevap.Hata(500, "Logo kaydı onayladı ama hizmet kartı SQL'de bulunamadı; işlendiği bilinmiyor.");
            var f = new List<string>();
            Esit(f, "DEFINITION_", ad, k.Ad);
            return f.Count > 0 ? DogrulamaTutmadi("Hizmet kartı", k.Ref, f) : Cevap.Basari(k.Ref);
        }

        Cevap HizmetGuncelle(bool alinan, Dictionary<string, object> g)
        {
            var kod = Kod(g, "CODE", StokKoduEnCok);
            var ad = Json.Metin(g, "DESCRIPTION", true);
            var k = oku.Hizmet(kod, HizmetKartTuru(alinan));
            if (k == null) return Cevap.Ret("Card not found");
            var h = yaz.Guncelle(alinan ? Nesne.AlinanHizmet : Nesne.VerilenHizmet, k.Ref, new AlanListesi().Ekle("DESCRIPTION", ad),
                new Dictionary<int, AlanListesi>(), new List<AlanListesi>());
            if (h != null) return Cevap.Ret(h);
            var y = oku.Hizmet(kod, HizmetKartTuru(alinan));
            var f = new List<string>();
            Esit(f, "DEFINITION_", ad, y == null ? null : y.Ad);
            return f.Count > 0 ? DogrulamaTutmadi("Hizmet kartı adı", k.Ref, f) : Cevap.Basari(k.Ref);
        }

        /* ---------------- Satın alma siparişi (rehber §5) ---------------- */

        sealed class SiparisSatiri
        {
            public int? Ref;
            public int Tur;
            public string Kod;
            public decimal Miktar;
            public decimal Fiyat;
            public decimal? Kdv;
            public string Birim;
            public string Termin;
            public string Aciklama;
        }

        sealed class Doviz
        {
            public int Tur;
            public decimal Kur;
        }

        static Doviz DovizCoz(Dictionary<string, object> g)
        {
            var tur = Json.Tam(g, "currencyCode", false);
            if (tur == null || tur.Value == 0) return null;
            var kur = Json.Sayi(g, "rate", false);
            if (kur == null || kur.Value <= 0) throw new GecersizIstek("Dövizli belgede rate (kur) sıfırdan büyük olmalı.");
            var d = new Doviz();
            d.Tur = tur.Value;
            d.Kur = kur.Value;
            return d;
        }

        static SiparisSatiri SiparisSatiriCoz(Dictionary<string, object> s)
        {
            var x = new SiparisSatiri();
            x.Ref = Json.Tam(s, "logicalRef", false);
            x.Tur = Secenek(s, "type", new[] { 0, 4 });
            x.Kod = Kod(s, "masterCode", StokKoduEnCok);
            x.Miktar = Pozitif(s, "quantity");
            x.Fiyat = Negatifsiz(s, "price", true).Value;
            x.Kdv = Negatifsiz(s, "vatRate", false);
            x.Birim = Json.Metin(s, "unitCode", true);
            x.Termin = Bicim.TarihDenetle(Json.Metin(s, "dueDate", false), "dueDate");
            x.Aciklama = Json.Metin(s, "description", false);
            return x;
        }

        // Satır alanları (rehber §5). İskonto TMI'de fiyata yedirilmiştir: DISCPER yazılmaz (tuzak 3). Termin satırdadır (tuzak 4).
        // Dövizde PRICE = EDT_PRICE * kur. yeni: XML ya da AppendLine ile açılan satır (ambar ve tutarlar da yazılır).
        // Kart 3007 a: var olan satırda Logo'daki değer korunur. Birim ve çevrim (UNIT_CONV1/2) yalnız birim değiştiyse yazılır; Logo'daki
        // birim bilinmiyorsa CORE'un siparişinde yazılır, Logo'da açılmış siparişte satır SiparisGuncelle'de reddedilir; ilk termin (ORG_DUE_DATE) yalnız yeni satırda yazılır, var olan satırda yalnız termin (DUE_DATE) değişir.
        AlanListesi SiparisSatiriAlanlari(SiparisSatiri x, Doviz d, bool yeni, string logoBirimi = null)
        {
            var a = new AlanListesi();
            a.Ekle("TYPE", x.Tur).Ekle("MASTER_CODE", x.Kod).Ekle("QUANTITY", x.Miktar);
            var tlFiyat = d == null ? x.Fiyat : Bicim.Yuvarla(x.Fiyat * d.Kur, 6);
            a.Ekle("PRICE", tlFiyat);
            if (d != null) a.Ekle("EDT_PRICE", x.Fiyat).Ekle("EDT_CURR", d.Tur).Ekle("RC_XRATE", d.Kur);
            if (x.Kdv != null) a.Ekle("VAT_RATE", x.Kdv.Value);
            if (yeni || !AyniBirim(logoBirimi, x.Birim)) a.Ekle("UNIT_CODE", x.Birim).Ekle("UNIT_CONV1", 1).Ekle("UNIT_CONV2", 1);
            if (x.Termin != null)
            {
                a.Ekle("DUE_DATE", x.Termin);
                if (yeni) a.Ekle("ORG_DUE_DATE", x.Termin);
            }
            if (x.Aciklama != null) a.Ekle("TRANS_DESCRIPTION", x.Aciklama);
            if (yeni)
            {
                a.Ekle("SOURCE_WH", ayar.AmbarNo);
                var tutar = Bicim.Yuvarla(x.Miktar * tlFiyat, 2);
                a.Ekle("TOTAL", tutar).Ekle("VAT_BASE", tutar).Ekle("VAT_AMOUNT", Bicim.Yuvarla(tutar * (x.Kdv ?? 0) / 100, 2));
            }
            return a;
        }

        // Kart 3066: yalnız XML ile açılan siparişin satırına; eski satın alma programının Logo'da çalışan XML gönderimindeki alanlar.
        // Logo Objects satırında (AppendLine) bu adlar denenmedi; düzenlemede eklenen satıra yazılmaz.
        static void XmlSatirEkleri(AlanListesi a, SiparisSatiri x, Doviz d)
        {
            a.Ekle("TOTAL_NET", a.Deger("TOTAL")).Ekle("ORG_QUANTITY", x.Miktar);
            if (d == null) return;
            var dovizTutar = Bicim.Yuvarla(x.Miktar * x.Fiyat, 2);
            a.Ekle("EXCLINE_PRICE", x.Fiyat).Ekle("EXCLINE_TOTAL", dovizTutar).Ekle("EXCLINE_VAT_AMOUNT", Bicim.Yuvarla(dovizTutar * (x.Kdv ?? 0) / 100, 2))
                .Ekle("EXCLINE_VAT_MATRAH", dovizTutar).Ekle("EXCLINE_LINE_NET", dovizTutar)
                // Kart 3072: ilk birim fiyatı döviz fiyatıdır (eski programda EDT_PRICE ve EXCLINE_PRICE ile aynı); TL satırda yazılmaz.
                .Ekle("ORG_PRICE", x.Fiyat);
        }

        // Birim kodu büyük-küçük harf ve baştaki/sondaki boşluk gözetmeden karşılaştırılır (VARSAYIM: Logo birim kodu harf duyarsız).
        static bool AyniBirim(string logo, string gelen)
        {
            return logo != null && gelen != null && string.Equals(logo.Trim(), gelen.Trim(), StringComparison.OrdinalIgnoreCase);
        }

        // Satırın kodu Logo'da var mı: malzeme satırı ITEMS, hizmet satırı alınan/verilen hizmet kartı.
        string KodYoksa(int tur, string kod, bool alinanHizmet, int sira)
        {
            if (tur == 0) return oku.MalzemeRef(kod) > 0 ? null : "Satır " + sira + ": malzeme " + kod + " Logo'da yok.";
            return oku.Hizmet(kod, HizmetKartTuru(alinanHizmet)) != null ? null : "Satır " + sira + ": hizmet " + kod + " Logo'da yok.";
        }

        Cevap SiparisEkle(Dictionary<string, object> g)
        {
            var no = Kod(g, "number", FisNoEnCok);
            var tarih = Bicim.TarihDenetle(Json.Metin(g, "date", true), "date");
            var cari = Json.Metin(g, "arpCode", true);
            var durum = Secenek(g, "orderStatus", new[] { 1, 4 });
            var d = DovizCoz(g);
            var proje = ProjeKoduOku(g);
            var satirlar = new List<SiparisSatiri>();
            foreach (var s in Satirlar(g, "lines")) satirlar.Add(SiparisSatiriCoz(s));

            var varolan = oku.Siparis(no, 2);
            if (varolan != null) return Cevap.Ret("Bu numarada satın alma siparişi zaten var (logicalRef " + varolan.Ref + ").");
            if (oku.CariRef(cari) == 0) return Cevap.Ret("Cari " + cari + " Logo'da yok.");
            for (var i = 0; i < satirlar.Count; i++)
            {
                var yok = KodYoksa(satirlar[i].Tur, satirlar[i].Kod, true, i + 1);
                if (yok != null) return Cevap.Ret(yok);
            }

            var x = new LogoXml("PURCHASE_ORDERS", "ORDER_SLIP");
            x.Alan("NUMBER", no).Alan("DATE", tarih).Alan("ARP_CODE", cari);
            // Ambar SOURCE_WH, işyeri DIVISION (SOURCEINDEX ve BRANCH etiket değil; tuzak 4).
            // Kart 3066: GL_CODE cari koduyla; dövizli fişte döviz kullanımı (CURRSEL_TOTAL 2) eski programın çalışan gönderimindeki gibi.
            x.Alan("GL_CODE", cari);
            if (proje != null) x.Alan("PROJECT_CODE", proje);
            x.Alan("SOURCE_WH", ayar.AmbarNo).Alan("DIVISION", ayar.IsyeriNo).Alan("ORDER_STATUS", durum).Alan("CURRSEL_TOTAL", d == null ? 1 : 2);
            if (d != null) x.Alan("CURRSEL_DETAILS", 2).Alan("CURR_TRANSACTIN", d.Tur).Alan("TC_RATE", d.Kur).Alan("RC_RATE", d.Kur);
            x.Ac("TRANSACTIONS");
            decimal brut = 0, kdvToplam = 0, dovizBrut = 0, dovizKdv = 0;
            foreach (var s in satirlar)
            {
                var a = SiparisSatiriAlanlari(s, d, true);
                XmlSatirEkleri(a, s, d);
                brut += (decimal)a.Deger("TOTAL");
                kdvToplam += (decimal)a.Deger("VAT_AMOUNT");
                if (d != null) { dovizBrut += (decimal)a.Deger("EXCLINE_TOTAL"); dovizKdv += (decimal)a.Deger("EXCLINE_VAT_AMOUNT"); }
                x.Ac("TRANSACTION").Alanlar(a).Kapat();
            }
            x.Kapat();
            // Kart 3072: iskonto fiyata yedirili; iskontolu toplam brüte eşit (eski programın gönderdiği gibi).
            x.Alan("TOTAL_GROSS", brut).Alan("TOTAL_DISCOUNTED", brut).Alan("TOTAL_VAT", kdvToplam).Alan("TOTAL_NET", brut + kdvToplam);
            if (d != null) x.Alan("EXCHINFO_GROSS_TOTAL", dovizBrut).Alan("EXCHINFO_TOTAL_DISCOUNTED", dovizBrut).Alan("EXCHINFO_TOTAL_VAT", dovizKdv);
            var h = yaz.XmlEkle(Nesne.SatinAlmaSiparisi, "PURCHASE_ORDERS", x.Bitir());
            if (h != null) return Cevap.Ret(h);

            var b = oku.Siparis(no, 2);
            if (b == null) return Cevap.Hata(500, "Logo kaydı onayladı ama sipariş SQL'de bulunamadı; işlendiği bilinmiyor.");
            var okunan = oku.SiparisSatirlari(b.Ref);
            var f = new List<string>();
            Esit(f, "CLIENT", cari, b.CariKod);
            Esit(f, "STATUS", durum, b.Durum);
            SatirlariKarsilastir(f, satirlar, okunan);
            if (brut > 0 && b.NetToplam <= 0) f.Add("NETTOTAL 0 kaldı");
            if (f.Count > 0) return DogrulamaTutmadi("Satın alma siparişi", b.Ref, f);
            return Cevap.Basari(b.Ref, "order", Kap(b.Ref, no, Refler(okunan)));
        }

        static void SatirlariKarsilastir(List<string> f, List<SiparisSatiri> beklenen, List<FisSatiri> okunan)
        {
            if (beklenen.Count != okunan.Count)
            {
                f.Add("satır sayısı beklenen " + beklenen.Count + ", Logo'da " + okunan.Count);
                return;
            }
            for (var i = 0; i < beklenen.Count; i++)
            {
                Esit(f, "satır " + (i + 1) + " LINETYPE", beklenen[i].Tur, okunan[i].SatirTuru);
                Esit(f, "satır " + (i + 1) + " kod", beklenen[i].Kod, okunan[i].Kod);
                Esit(f, "satır " + (i + 1) + " AMOUNT", beklenen[i].Miktar, okunan[i].Miktar);
            }
        }

        static List<int> Refler(List<FisSatiri> satirlar)
        {
            var l = new List<int>();
            foreach (var s in satirlar) l.Add(s.Ref);
            return l;
        }

        Cevap SiparisSatirlari(string no)
        {
            var b = oku.Siparis(no, 2);
            if (b == null) return Cevap.Hata(404, "Order not found");
            return new Cevap(200, SatirListesi(Refler(oku.SiparisSatirlari(b.Ref))));
        }

        // Kart 2987: Logo'da CORE MES dışında açılmış satın alma siparişini düzeltmeden önce okuma (D7). Yalnız okur; tür sabit TRCODE 2
        // (satış siparişi ya da başka fiş bu yoldan okunmaz). Fiyat taşıdığı için ayarla açılır; kapalıyken uç yokmuş gibi 404 döner.
        // Kayıt numarası (logicalRef) Logo'dan gelir; düzeltme yazımı bu numarayı kullanır, istemcinin verdiği numara kullanılmaz.
        Cevap SiparisIcerigiOku(string no)
        {
            if (!ayar.SiparisIcerigi) return Cevap.Hata(404, "Not found");
            SiparisIcerigi b;
            try { b = oku.SatinAlmaSiparisiIcerigi(no); }
            catch (BirdenCokKayit e) { return Cevap.Hata(409, e.Message); }
            if (b == null) return Cevap.Hata(404, "Order not found");
            var o = new Dictionary<string, object>();
            o["logicalRef"] = b.Ref;
            o["number"] = b.No;
            o["date"] = TarihMetni(b.Tarih);
            o["arpCode"] = b.CariKod;
            o["currencyType"] = b.DovizTuru;
            o["rate"] = b.Kur;
            o["status"] = b.Durum;
            o["cancelled"] = b.Iptal;
            var l = new List<object>();
            foreach (var x in b.Satirlar)
            {
                var r = new Dictionary<string, object>();
                r["logicalRef"] = x.Ref;
                r["type"] = x.SatirTuru;
                r["code"] = x.Kod;
                r["name"] = x.Ad;
                r["quantity"] = x.Miktar;
                r["unitCode"] = x.Birim;
                r["price"] = x.Fiyat;
                r["currencyPrice"] = x.DovizFiyati;
                r["vatRate"] = x.Kdv;
                r["dueDate"] = TarihMetni(x.Termin);
                r["description"] = x.Aciklama;
                r["closed"] = x.Kapali;
                l.Add(r);
            }
            o["lines"] = l;
            return new Cevap(200, o);
        }

        static string TarihMetni(DateTime? t)
        {
            return t == null ? null : t.Value.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        }

        // Read+Modify+Post (tuzak 2). Gövdede olmayan açık satır kapatılır (ORDER_CLOSED, tuzak 5); kayıtsız satır eklenir.
        // Ölçülen başlık alanları DATE ve ORDER_STATUS'tur; cari ve döviz türü değişikliği yazılmaz.
        // orderStatus gelmezse ORDER_STATUS yazılmaz: Logo'da elle değiştirilen durum düzenlemeyle ezilmez (kart 2961).
        Cevap SiparisGuncelle(Dictionary<string, object> g)
        {
            var kayit = Json.Tam(g, "logicalRef", true).Value;
            var no = Kod(g, "number", FisNoEnCok);
            var tarih = Bicim.TarihDenetle(Json.Metin(g, "date", true), "date");
            var cari = Json.Metin(g, "arpCode", true);
            int? durum = g.ContainsKey("orderStatus") ? Secenek(g, "orderStatus", new[] { 1, 4 }) : (int?)null;
            // externalOrder: CORE MES dışında, Logo'da açılmış siparişin düzeltmesi (D7). Orada Logo'daki birim okunamazsa yazılmaz.
            object disDeger;
            var disarida = g.TryGetValue("externalOrder", out disDeger);
            if (disarida && !(disDeger is bool)) throw new GecersizIstek("externalOrder true ya da false olmalı.");
            disarida = disarida && (bool)disDeger;
            var d = DovizCoz(g);
            var satirlar = new List<SiparisSatiri>();
            foreach (var s in Satirlar(g, "lines")) satirlar.Add(SiparisSatiriCoz(s));

            var b = oku.SiparisRefIle(kayit, 2);
            if (b == null) return Cevap.Ret("Order not found");
            if (b.Iptal) return Cevap.Ret("Sipariş Logo'da iptal edilmiş; düzenlenmez.");
            if (b.No != no) return Cevap.Ret("Sipariş numarası Logo'dakiyle uyuşmuyor.");
            if (b.CariKod != cari) return Cevap.Ret("Cari değişikliği Logo'ya yazılmaz; Logo'da elle düzeltin.");
            if (b.DovizTuru != (d == null ? 0 : d.Tur)) return Cevap.Ret("Döviz türü değişikliği Logo'ya yazılmaz; Logo'da elle düzeltin.");
            var mevcut = oku.SiparisSatirlari(kayit);
            var mevcutRef = new Dictionary<int, FisSatiri>();
            foreach (var s in mevcut) mevcutRef[s.Ref] = s;
            // Satır birimi okuması ölçülmedi (2980 b). Logo'da açılmış siparişte (externalOrder) okunamayan birim ret verir, Logo'ya hiçbir şey
            // gitmez: 1/1 çevrimi yazmak Logo'daki gerçek çevrimi sessizce ezerdi (3007 Güvenlik K2, K3). CORE'un kendi siparişinde birimi CORE
            // yazmıştır; okuma hatası bugün çalışan düzenlemeyi durdurmasın diye birim eskisi gibi yazılır (Test D1).
            Dictionary<int, string> birimler;
            try { birimler = oku.SiparisSatirBirimleri(kayit); }
            catch (LogoBaglanamadi) { throw; }
            catch (LogoOturumKoptu) { throw; }
            catch (GecersizIstek) { throw; }
            catch (Exception e)
            {
                if (disarida) return Cevap.Ret("Sipariş satırlarının Logo'daki birimi okunamadı (" + e.GetType().Name + "); Logo'ya yazılmadı.");
                birimler = null;
            }

            var degisen = new Dictionary<int, AlanListesi>();
            var yeniler = new List<AlanListesi>();
            var yeniSatirlar = new List<SiparisSatiri>();
            var govdedeki = new HashSet<int>();
            for (var i = 0; i < satirlar.Count; i++)
            {
                var s = satirlar[i];
                var yok = KodYoksa(s.Tur, s.Kod, true, i + 1);
                if (yok != null) return Cevap.Ret(yok);
                if (s.Ref == null)
                {
                    yeniler.Add(SiparisSatiriAlanlari(s, d, true));
                    yeniSatirlar.Add(s);
                    continue;
                }
                FisSatiri m;
                if (!mevcutRef.TryGetValue(s.Ref.Value, out m)) return Cevap.Ret("Satır " + (i + 1) + ": Logo satırı " + s.Ref + " bu siparişte yok.");
                if (m.Kapali) return Cevap.Ret("Satır " + (i + 1) + ": Logo'da kapalı satır değiştirilmez.");
                if (!govdedeki.Add(s.Ref.Value)) return Cevap.Ret("Satır " + (i + 1) + ": aynı Logo satırı iki kez verilmiş.");
                string logoBirimi = null;
                if ((birimler == null || !birimler.TryGetValue(s.Ref.Value, out logoBirimi)) && disarida)
                    return Cevap.Ret("Satır " + (i + 1) + ": Logo satırı " + s.Ref + " biriminin Logo'daki değeri okunamadı; Logo'ya yazılmadı.");
                degisen[s.Ref.Value] = SiparisSatiriAlanlari(s, d, false, logoBirimi);
            }
            var kapanan = new List<int>();
            foreach (var m in mevcut)
            {
                if (govdedeki.Contains(m.Ref) || m.Kapali) continue;
                degisen[m.Ref] = new AlanListesi().Ekle("ORDER_CLOSED", 1);
                kapanan.Add(m.Ref);
            }
            var baslik = new AlanListesi().Ekle("DATE", tarih);
            if (durum != null) baslik.Ekle("ORDER_STATUS", durum.Value);
            var h = yaz.Guncelle(Nesne.SatinAlmaSiparisi, kayit, baslik, degisen, yeniler);
            if (h != null) return Cevap.Ret(h);

            var sonra = oku.SiparisSatirlari(kayit);
            var sonraRef = new Dictionary<int, FisSatiri>();
            foreach (var s in sonra) sonraRef[s.Ref] = s;
            var f = new List<string>();
            Esit(f, "satır sayısı", mevcut.Count + yeniler.Count, sonra.Count);
            foreach (var s in satirlar)
            {
                if (s.Ref == null) continue;
                FisSatiri o;
                if (!sonraRef.TryGetValue(s.Ref.Value, out o)) { f.Add("satır " + s.Ref + " kayboldu"); continue; }
                Esit(f, "satır " + s.Ref + " kod", s.Kod, o.Kod);
                Esit(f, "satır " + s.Ref + " AMOUNT", s.Miktar, o.Miktar);
            }
            foreach (var r in kapanan)
            {
                FisSatiri o;
                if (!sonraRef.TryGetValue(r, out o) || !o.Kapali) f.Add("satır " + r + " kapanmadı");
            }
            var eklenen = new List<FisSatiri>();
            foreach (var s in sonra) if (!mevcutRef.ContainsKey(s.Ref)) eklenen.Add(s);
            if (eklenen.Count == yeniSatirlar.Count) SatirlariKarsilastir(f, yeniSatirlar, eklenen);
            return f.Count > 0 ? DogrulamaTutmadi("Sipariş düzenlemesi", kayit, f) : Cevap.Basari(kayit);
        }

        Cevap SiparisKapat(string no, Dictionary<string, object> g)
        {
            var refler = Json.TamListe(g, "lineRefs");
            if (refler.Count == 0) throw new GecersizIstek("lineRefs boş.");
            var b = oku.Siparis(no, 2);
            if (b == null) return Cevap.Ret("Order not found");
            var mevcut = new Dictionary<int, FisSatiri>();
            foreach (var s in oku.SiparisSatirlari(b.Ref)) mevcut[s.Ref] = s;
            var degisen = new Dictionary<int, AlanListesi>();
            foreach (var r in refler)
            {
                FisSatiri s;
                if (!mevcut.TryGetValue(r, out s)) return Cevap.Ret("Logo satırı " + r + " bu siparişte yok.");
                if (!s.Kapali) degisen[r] = new AlanListesi().Ekle("ORDER_CLOSED", 1);
            }
            if (degisen.Count > 0)
            {
                var h = yaz.Guncelle(Nesne.SatinAlmaSiparisi, b.Ref, new AlanListesi(), degisen, new List<AlanListesi>());
                if (h != null) return Cevap.Ret(h);
            }
            var f = new List<string>();
            var sonra = new Dictionary<int, FisSatiri>();
            foreach (var s in oku.SiparisSatirlari(b.Ref)) sonra[s.Ref] = s;
            foreach (var r in refler)
            {
                FisSatiri s;
                if (!sonra.TryGetValue(r, out s) || !s.Kapali) f.Add("satır " + r + " kapanmadı");
            }
            return f.Count > 0 ? DogrulamaTutmadi("Satır kapatma", b.Ref, f) : Cevap.Basari(b.Ref);
        }

        // İptal: Read + başlık CANCELLED=1 + Post; fiş silinmez (rehber §5). Yinelenen iptal zararsızdır.
        Cevap SiparisIptal(string no)
        {
            var b = oku.Siparis(no, 2);
            if (b == null) return Cevap.Ret("Order not found");
            if (b.Iptal) return Cevap.Basari(b.Ref);
            var h = yaz.Guncelle(Nesne.SatinAlmaSiparisi, b.Ref, new AlanListesi().Ekle("CANCELLED", 1), new Dictionary<int, AlanListesi>(), new List<AlanListesi>());
            if (h != null) return Cevap.Ret(h);
            var s = oku.Siparis(no, 2);
            return s != null && s.Iptal ? Cevap.Basari(b.Ref) : DogrulamaTutmadi("Sipariş iptali", b.Ref, new List<string> { "CANCELLED 1 olmadı" });
        }

        // Mal kabul: alış irsaliyesi satırları, STLINE.LOGICALREF > son görülen (rehber §10; tarihle değil).
        Cevap MalKabul(Dictionary<string, string> sorgu)
        {
            string m;
            var son = 0;
            if (sorgu.TryGetValue("since", out m) && m != "" && (!int.TryParse(m, NumberStyles.None, CultureInfo.InvariantCulture, out son)))
                throw new GecersizIstek("since tam sayı olmalı.");
            var l = new List<object>();
            foreach (var s in oku.MalKabul(son, MalKabulEnCok))
            {
                var o = new Dictionary<string, object>();
                o["logicalRef"] = s.Ref;
                o["orderLineRef"] = s.SiparisSatirRef;
                o["orderRef"] = s.SiparisRef;
                o["ficheNo"] = s.FisNo;
                o["itemCode"] = s.MalzemeKodu;
                o["quantity"] = s.Miktar;
                o["unitCode"] = s.Birim;
                l.Add(o);
            }
            return new Cevap(200, l);
        }

        // 3345 a: irsaliyeler yalnız okunur. from zorunludur (ilk okuma tarihle sınırlı, Risk N2); changedAfter verilirse değişenler okunur
        // (Logo'nun değişme zamanı ve eşitte başlık kaydı; since o zamandaki son başlık kaydıdır). Firma ve dönem cevaptadır: imleç dönem başına tutulur.
        Cevap IrsaliyeListesi(Dictionary<string, string> sorgu)
        {
            var son = Imlec(sorgu);
            var baslangic = GunZorunlu(sorgu, "from");
            string m;
            List<IrsaliyeBasligi> l;
            if (sorgu.TryGetValue("changedAfter", out m) && m != "")
            {
                DateTime sonra;
                if (!DateTime.TryParseExact(m, DegismeBicimi, CultureInfo.InvariantCulture, DateTimeStyles.None, out sonra))
                    throw new GecersizIstek("changedAfter " + DegismeBicimi + " olmalı.");
                l = oku.DegisenIrsaliyeler(sonra, son, baslangic, IrsaliyeSayfasi);
            }
            else l = oku.Irsaliyeler(son, baslangic, IrsaliyeSayfasi);
            var d = new List<object>();
            foreach (var b in l) d.Add(IrsaliyeNesnesi(b));
            var g = DonemliCevap();
            g["dispatches"] = d;
            return new Cevap(200, g);
        }

        Cevap IrsaliyeRefleri(Dictionary<string, string> sorgu)
        {
            var g = DonemliCevap();
            g["refs"] = oku.IrsaliyeRefleri(GunZorunlu(sorgu, "from"));
            return new Cevap(200, g);
        }

        const string DegismeBicimi = "yyyy-MM-ddTHH:mm:ss.fff";

        // 4154: fatura başlıkları ve cari hareketler yalnız okunur (sözleşme sunucu/moduller/logo/fatura-cari-sozlesmesi.ts). Zarf { firm, period, data,
        // next }: kayıt numarası dönem tablosunundur. type ve from zorunlu; period verilirse o dönemin tablosu okunur ve cevapta o dönem yazar.
        public const int FaturaSayfasi = 500;
        // Değişme zamanı yardımcının (Logo sunucusunun) saat dilimindedir; CORE'a dilimli ISO gider, after dilimli ya da UTC ISO gelir.
        const string DilimliZaman = "yyyy-MM-ddTHH:mm:ss.fffzzz";

        Cevap FaturaListesi(Dictionary<string, string> sorgu)
        {
            string tur;
            if (!sorgu.TryGetValue("type", out tur) || !Sorgular.FaturaTurKodlari.ContainsKey(tur)) throw new GecersizIstek("type satis, alis, satis-iade ya da alis-iade olmalı.");
            var son = Imlec(sorgu);
            var baslangic = GunZorunlu(sorgu, "from");
            var donem = 0;
            string m;
            if (sorgu.TryGetValue("period", out m) && m != "" && (!int.TryParse(m, NumberStyles.None, CultureInfo.InvariantCulture, out donem) || donem < 1 || donem > 99))
                throw new GecersizIstek("period 1-99 arası tam sayı olmalı.");
            var l = oku.FaturaBasliklari(tur, son, baslangic, donem, FaturaSayfasi);
            var z = FaturaSayfasiYaz(l, son, false);
            if (donem > 0) z["period"] = donem;
            return new Cevap(200, z);
        }

        Cevap DegisenFaturalar(Dictionary<string, string> sorgu)
        {
            string m;
            DateTimeOffset sonra;
            if (!sorgu.TryGetValue("after", out m) || !DateTimeOffset.TryParse(m, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out sonra) || m.IndexOf('T') < 0)
                throw new GecersizIstek("after ISO zaman olmalı.");
            var son = Imlec(sorgu);
            var l = oku.DegisenFaturalar(sonra.ToLocalTime().DateTime, son, GunZorunlu(sorgu, "from"), FaturaSayfasi);
            return new Cevap(200, FaturaSayfasiYaz(l, son, true));
        }

        Dictionary<string, object> FaturaSayfasiYaz(List<FaturaBasligiKaydi> l, int son, bool degisen)
        {
            var d = new List<object>();
            foreach (var b in l)
            {
                var o = new Dictionary<string, object>();
                o["logicalRef"] = b.Ref;
                o["invoiceNo"] = b.FaturaNo;
                o["date"] = b.Tarih.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
                o["arpCode"] = b.CariKodu;
                o["currencyType"] = b.DovizTuru;
                o["netAmount"] = b.Net;
                o["vatAmount"] = b.Kdv;
                o["grossAmount"] = b.Brut;
                o["cancelled"] = b.Iptal;
                if (degisen)
                {
                    o["type"] = Sorgular.FaturaTurAdi(b.Tur);
                    o["modifiedAt"] = b.Degisme.HasValue
                        ? new DateTimeOffset(DateTime.SpecifyKind(b.Degisme.Value, DateTimeKind.Local)).ToString(DilimliZaman, CultureInfo.InvariantCulture) : null;
                }
                d.Add(o);
                if (b.Ref > son) son = b.Ref;
            }
            var z = Sayfa(d, son, l.Count >= FaturaSayfasi);
            z["firm"] = ayar.FirmaNo;
            z["period"] = ayar.DonemNo;
            return z;
        }

        // MODULENR -> tür adı (4154; topluluk belgesi, DOĞRULANMADI); bilinmeyen modül sayısıyla.
        static string CariHareketTuru(int modul)
        {
            switch (modul)
            {
                case 4: return "fatura";
                case 5: return "cari-fis";
                case 7: return "banka";
                case 10: return "kasa";
                case 61: return "cek-senet";
                default: return "modul-" + modul.ToString(CultureInfo.InvariantCulture);
            }
        }

        Cevap CariHareketleri(Dictionary<string, string> sorgu)
        {
            var son = Imlec(sorgu);
            var l = oku.CariHareketleri(son, GunZorunlu(sorgu, "from"), FaturaSayfasi);
            var d = new List<object>();
            foreach (var h in l)
            {
                var o = new Dictionary<string, object>();
                o["logicalRef"] = h.Ref;
                o["arpCode"] = h.CariKodu;
                o["date"] = h.Tarih.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
                o["kind"] = CariHareketTuru(h.Modul);
                o["documentNo"] = h.BelgeNo;
                o["debit"] = h.Borc;
                o["credit"] = h.Alacak;
                o["currencyType"] = h.DovizTuru;
                d.Add(o);
                if (h.Ref > son) son = h.Ref;
            }
            var z = Sayfa(d, son, l.Count >= FaturaSayfasi);
            z["firm"] = ayar.FirmaNo;
            z["period"] = ayar.DonemNo;
            return new Cevap(200, z);
        }

        Dictionary<string, object> DonemliCevap()
        {
            var g = new Dictionary<string, object>();
            g["firm"] = ayar.FirmaNo;
            g["period"] = ayar.DonemNo;
            return g;
        }

        static DateTime GunZorunlu(Dictionary<string, string> sorgu, string ad)
        {
            string m;
            DateTime t;
            if (!sorgu.TryGetValue(ad, out m) || !DateTime.TryParseExact(m, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out t))
                throw new GecersizIstek(ad + " yyyy-MM-dd olmalı.");
            return t;
        }

        static Dictionary<string, object> IrsaliyeNesnesi(IrsaliyeBasligi b)
        {
            var o = new Dictionary<string, object>();
            o["logicalRef"] = b.Ref;
            o["trCode"] = b.Tur;
            o["ficheNo"] = b.FisNo;
            o["docNumber"] = b.BelgeNo;
            o["date"] = b.Tarih.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
            o["cancelled"] = b.Iptal;
            o["warehouseNr"] = b.AmbarNo;
            o["arpCode"] = b.CariKodu;
            o["arpName"] = b.CariAdi;
            o["invoiceNo"] = b.FaturaNo;
            o["eDespatch"] = b.EIrsaliye;
            o["modifiedAt"] = b.Degisme.HasValue ? b.Degisme.Value.ToString(DegismeBicimi, CultureInfo.InvariantCulture) : null;
            var l = new List<object>();
            foreach (var s in b.Satirlar)
            {
                var x = new Dictionary<string, object>();
                x["logicalRef"] = s.Ref;
                x["itemCode"] = s.MalzemeKodu;
                x["itemName"] = s.MalzemeAdi;
                x["quantity"] = s.Miktar;
                x["unitCode"] = s.Birim;
                x["price"] = s.Fiyat;
                x["currency"] = s.DovizTuru;
                x["currencyPrice"] = s.DovizFiyati;
                x["orderRef"] = s.SiparisRef;
                x["orderLineRef"] = s.SiparisSatirRef;
                x["orderNo"] = s.SiparisNo;
                l.Add(x);
            }
            o["lines"] = l;
            return o;
        }

        Cevap Faturalar(string no)
        {
            var b = oku.Siparis(no, 2);
            if (b == null) return Cevap.Hata(404, "Order not found");
            var l = new List<object>();
            foreach (var x in oku.Faturalar(b.Ref))
            {
                var o = new Dictionary<string, object>();
                o["logicalRef"] = x.Ref;
                o["number"] = x.No;
                o["trCode"] = x.Tur;
                o["cancelled"] = x.Iptal;
                l.Add(o);
            }
            return new Cevap(200, l);
        }

        /* ---------------- Talep fişi ve karşılama (rehber §6) ---------------- */

        Cevap TalepEkle(Dictionary<string, object> g)
        {
            var no = Kod(g, "number", FisNoEnCok);
            var tarih = Bicim.TarihDenetle(Json.Metin(g, "date", true), "date");
            var durum = Secenek(g, "logoStatus", new[] { 0, 1 });
            var proje = ProjeKoduOku(g);
            var satirlar = Satirlar(g, "lines");
            var kalemler = new List<SiparisSatiri>();
            foreach (var s in satirlar)
            {
                var k = new SiparisSatiri();
                k.Tur = TalepSatirTuru(s);
                k.Kod = Kod(s, "itemCode", StokKoduEnCok);
                k.Miktar = Pozitif(s, "amount");
                k.Birim = Json.Metin(s, "unitCode", true);
                k.Termin = Bicim.TarihDenetle(Json.Metin(s, "procureDate", false), "procureDate");
                kalemler.Add(k);
            }
            var varolan = oku.Talep(no);
            if (varolan != null) return Cevap.Ret("Bu numarada talep fişi zaten var (logicalRef " + varolan.Ref + ").");
            // 4667: hizmet satırı alınan hizmet kartında aranır (aynı kodlu malzeme kartı kullanılmaz); kart kayıtları yazma sonrası denetim içindir.
            var hizmetli = false;
            var kartlar = new List<int>();
            for (var i = 0; i < kalemler.Count; i++)
            {
                var yok = KodYoksa(kalemler[i].Tur, kalemler[i].Kod, true, i + 1);
                if (yok != null) return Cevap.Ret(yok);
                if (kalemler[i].Tur == TalepHizmetSatiri) { hizmetli = true; kartlar.Add(oku.Hizmet(kalemler[i].Kod, HizmetKartTuru(true)).Ref); }
                else kartlar.Add(oku.MalzemeRef(kalemler[i].Kod));
            }
            if (hizmetli)
            {
                var engel = TalepHizmetEngeli();
                if (engel != null) return Cevap.Ret(engel);
            }

            var simdi = saat();
            var x = new LogoXml("DEMAND_FICHES", "DEMAND_VOUCHER");
            // Belge no etiketi talep fişinde DO_CODE'dur, DOC_NUMBER yok (tuzak 7); TMI belge no göndermez.
            x.Alan("NUMBER", no).Alan("DATE", tarih).Alan("TIME", Bicim.LogoSaati(simdi.Hour, simdi.Minute, simdi.Second)).Alan("STATUS", durum);
            if (proje != null) x.Alan("PROJECT_CODE", proje);
            x.Alan("LINE_CNT", kalemler.Count).Ac("TRANSACTIONS");
            for (var i = 0; i < kalemler.Count; i++)
            {
                var k = kalemler[i];
                x.Ac("TRANSACTION").Alan("ITEM_CODE", k.Kod).Alan("AMOUNT", k.Miktar).Alan("MEET_AMOUNT", 0m);
                x.Alan("UNIT_CODE", k.Birim).Alan("UNIT_CONV1", 1).Alan("UNIT_CONV2", 1).Alan("MEET_TYPE", 0);
                if (k.Termin != null) x.Alan("PROCURE_DATE", k.Termin);
                x.Alan("STATUS", durum).Alan("LINE_TYPE", k.Tur).Alan("LINE_NO", i + 1).Alan("USER_NAME", TalepKullanicisi);
                x.Kapat();
            }
            var h = yaz.XmlEkle(Nesne.TalepFisi, "DEMAND_FICHES", x.Bitir());
            if (h != null) return Cevap.Ret(h);

            var b = oku.Talep(no);
            if (b == null) return Cevap.Hata(500, "Logo kaydı onayladı ama talep fişi SQL'de bulunamadı; işlendiği bilinmiyor.");
            var refler = yaz.SatirRefleri(Nesne.TalepFisi, b.Ref);
            if (refler == null) return DogrulamaTutmadi("Talep fişi", b.Ref, new List<string> { "satırlar okunamadı" });
            var okunan = oku.TalepSatirlari(refler);
            var f = new List<string>();
            Esit(f, "STATUS", durum, b.Durum);
            Esit(f, "satır sayısı", kalemler.Count, okunan.Count);
            if (okunan.Count == kalemler.Count)
                for (var i = 0; i < kalemler.Count; i++)
                {
                    Esit(f, "satır " + (i + 1) + " AMOUNT", kalemler[i].Miktar, okunan[i].Miktar);
                    Esit(f, "satır " + (i + 1) + " STATUS", durum, okunan[i].Durum);
                }
            if (hizmetli && okunan.Count == kalemler.Count) TalepSatirKartlariniDenetle(f, refler, kalemler.ConvertAll(s => s.Tur), kartlar);
            if (f.Count > 0) return DogrulamaTutmadi("Talep fişi", b.Ref, f);
            return Cevap.Basari(b.Ref, "fiche", Kap(b.Ref, no, refler));
        }

        // doDemandPegging (rehber §6.2): yalnız onaylı (STATUS 1) talep fişine yazılır; öneri fişte Logo "[code=0] ''" ile reddeder.
        Cevap KarsilamaEkle(Dictionary<string, object> g)
        {
            var talepSatir = Json.Tam(g, "demandLineRef", true).Value;
            var siparisSatir = Json.Tam(g, "orderLineRef", true).Value;
            var miktar = Pozitif(g, "amount");
            var kod = Kod(g, "itemCode", StokKoduEnCok);
            var birim = Json.Metin(g, "unitCode", true);
            var cari = Json.Metin(g, "arpCode", true);
            if (talepSatir <= 0 || siparisSatir <= 0) throw new GecersizIstek("Satır kayıt numaraları sıfırdan büyük olmalı.");

            var talep = oku.TalepSatirlari(new List<int> { talepSatir });
            if (talep.Count == 0) return Cevap.Ret("Talep satırı " + talepSatir + " Logo'da yok.");
            if (talep[0].Durum != 1 && talep[0].Durum != 2) return Cevap.Ret("Talep fişi onaylı değil (STATUS 1 olmalı); karşılama yazılmaz.");
            var once = talep[0].Karsilanan;
            var varolan = oku.KarsilamaBul(talepSatir, siparisSatir);
            if (varolan != null) return Cevap.Ret("Bu talep ve sipariş satırı zaten bağlı (logicalRef " + varolan.Ref + ").");

            var a = new AlanListesi();
            a.Ekle("DEMAND_REFERENCE", talepSatir).Ekle("CHILD_TYPE", 0).Ekle("CHILD_REFERENCE", siparisSatir).Ekle("LINE_TYPE", 4).Ekle("FICHE_TYPE", 0);
            a.Ekle("MEET_AMNT", miktar).Ekle("MAIN_MEET_AMNT", miktar).Ekle("ORD_PERIOD", ayar.DonemNo);
            a.Ekle("ITEM_CODE", kod).Ekle("MAIN_ITEM_CODE", kod).Ekle("U_EDIT", birim).Ekle("MAIN_U_EDIT", birim).Ekle("ARP_CODE", cari);
            int yeniRef;
            var h = yaz.AlanlaEkle(Nesne.TalepKarsilama, a, new List<AlanListesi>(), new AlanListesi(), out yeniRef);
            if (h != null) return Cevap.Ret(h);

            var k = oku.KarsilamaBul(talepSatir, siparisSatir);
            if (k == null) return Cevap.Hata(500, "Logo kaydı onayladı ama karşılama SQL'de bulunamadı; işlendiği bilinmiyor.");
            var f = new List<string>();
            Esit(f, "MEETAMNT", miktar, k.Miktar);
            var sonra = oku.TalepSatirlari(new List<int> { talepSatir });
            if (sonra.Count == 0 || sonra[0].Karsilanan < once + miktar) f.Add("talep satırının MEETAMNT'ı artmadı");
            return f.Count > 0 ? DogrulamaTutmadi("Talep karşılaması", k.Ref, f) : Cevap.Basari(k.Ref);
        }

        Cevap KarsilamalariOku(int siparisRef)
        {
            var l = new List<object>();
            foreach (var k in oku.Karsilamalar(siparisRef))
            {
                var o = new Dictionary<string, object>();
                o["logicalRef"] = k.Ref;
                o["orderLineRef"] = k.SiparisSatirRef;
                o["demandLineRef"] = k.TalepSatirRef;
                o["amount"] = k.Miktar;
                l.Add(o);
            }
            return new Cevap(200, l);
        }

        // Geri alma: doğrudan Delete talep satırını geri almaz; önce MEET_AMNT=0 ve MAIN_MEET_AMNT=0 ile Post, sonra Delete (rehber §6.2).
        Cevap KarsilamalariKaldir(int siparisRef)
        {
            var liste = oku.Karsilamalar(siparisRef);
            if (liste.Count == 0) return Cevap.Hata(404, "No pegging");
            var talepRefleri = new List<int>();
            var dusecek = new Dictionary<int, decimal>();
            foreach (var k in liste)
            {
                if (!dusecek.ContainsKey(k.TalepSatirRef)) { dusecek[k.TalepSatirRef] = 0; talepRefleri.Add(k.TalepSatirRef); }
                dusecek[k.TalepSatirRef] += k.Miktar;
            }
            var once = new Dictionary<int, decimal>();
            foreach (var t in oku.TalepSatirlari(talepRefleri)) once[t.Ref] = t.Karsilanan;
            foreach (var k in liste)
            {
                var h = yaz.Guncelle(Nesne.TalepKarsilama, k.Ref, new AlanListesi().Ekle("MEET_AMNT", 0m).Ekle("MAIN_MEET_AMNT", 0m),
                    new Dictionary<int, AlanListesi>(), new List<AlanListesi>());
                if (h != null) return Cevap.Ret(h);
                h = yaz.Sil(Nesne.TalepKarsilama, k.Ref);
                if (h != null) return Cevap.Ret(h);
            }
            var kalan = oku.Karsilamalar(siparisRef);
            var f = new List<string>();
            if (kalan.Count > 0) f.Add(kalan.Count + " karşılama kaldı");
            foreach (var t in oku.TalepSatirlari(talepRefleri))
            {
                decimal o;
                if (once.TryGetValue(t.Ref, out o) && t.Karsilanan > o - dusecek[t.Ref]) f.Add("talep satırı " + t.Ref + " MEETAMNT geri alınmadı");
            }
            return f.Count > 0 ? DogrulamaTutmadi("Karşılama kaldırma", siparisRef, f) : Cevap.Basari(siparisRef);
        }

        /* ---------------- Satış teklifi ve tekliften satış siparişi (rehber §8, §9) ---------------- */

        Cevap SatisMusterisiOku(string cari)
        {
            var m = oku.SatisMusterileri(cari);
            if (m.Kodlar.Count == 0) return Cevap.Hata(404, "Customer not found");
            // 3391: bağlı bütün CRM müşteri kodları (ilki tekliflerde kullanılır) ve bağ sayısı; eski alanlar değişmez.
            var c = Cevap.Basari(oku.CariRef(cari), "customers", m.Kodlar.ToArray());
            ((Dictionary<string, object>)c.Govde)["customerCount"] = Math.Max(m.Sayi, m.Kodlar.Count);
            // 3391-2: teklifte salesCustomerCode alanını denetleyip kullanır; CORE bu bilgi olmadan seçili kodla teklif göndermez.
            ((Dictionary<string, object>)c.Govde)["salesCustomerCodeAccepted"] = true;
            return c;
        }

        // 3471: not ve açıklama alanları. Logo'nun not alanları kısa ve sayılıdır (GENEXP1-4, NOTES1-4; 50 karakter, VARSAYIM: uzunluk ölçülmedi);
        // uzun not kelime bölmeden parçalara ayrılır, sığmayan kısım yazılmaz. Satır açıklaması 250 karakterde kesilir (VARSAYIM, ölçülmedi).
        public const int NotParcasi = 50, NotParcaSayisi = 4, SatirAciklamasiEnCok = 250, MusteriSiparisNoEnCok = 40;

        internal static List<string> NotParcalari(string not)
        {
            var l = new List<string>();
            if (string.IsNullOrWhiteSpace(not)) return l;
            var kalan = string.Join(" ", not.Split(new[] { ' ', '\t', '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries));
            while (kalan.Length > 0 && l.Count < NotParcaSayisi)
            {
                if (kalan.Length <= NotParcasi) { l.Add(kalan); break; }
                var kes = kalan.LastIndexOf(' ', NotParcasi);
                if (kes <= 0) kes = NotParcasi;
                l.Add(kalan.Substring(0, kes).TrimEnd());
                kalan = kalan.Substring(kes).TrimStart();
            }
            return l;
        }

        static string SatirAciklamasi(Dictionary<string, object> s)
        {
            var a = Json.Metin(s, "description", false);
            return a == null ? null : a.Length <= SatirAciklamasiEnCok ? a : a.Substring(0, SatirAciklamasiEnCok);
        }

        // New() + FieldByName; alan adları tablo kolonu stilinde. TRCODE 1 zorunlu (New() varsayılanı 2 = alınan teklif), SLSCUSTCODE zorunlu (yoksa 4208).
        // ALTNR yazılmaz, satıra STATUS yazılmaz, LASTREVISION satırlardan SONRA yazılır (tuzak 9).
        Cevap TeklifEkle(Dictionary<string, object> g)
        {
            var no = Kod(g, "number", FisNoEnCok);
            var tarih = Bicim.TarihDenetle(Json.Metin(g, "date", true), "date");
            var cari = Json.Metin(g, "arpCode", true);
            var gecerlilik = Bicim.TarihDenetle(Json.Metin(g, "validUntil", false), "validUntil");
            var secili = Json.Metin(g, "salesCustomerCode", false);
            var durum = Secenek(g, "status", new[] { 0, 1, 4 });
            var notlar = NotParcalari(Json.Metin(g, "note", false));
            // 4636 C: proje kodu yalnız alan adı ölçülmüşse yazılır; değilse yok sayılır, cevapta yankılanmaz (CORE projesiz gitti sayar).
            var proje = ayar.TeklifProjeAlani == null ? null : ProjeKoduOku(g);
            var d = DovizCoz(g);
            var satirlar = new List<SiparisSatiri>();
            var iskontolar = new List<decimal?>();
            var aciklamalar = new List<string>();
            foreach (var s in Satirlar(g, "lines"))
            {
                var x = new SiparisSatiri();
                x.Tur = Secenek(s, "type", new[] { 0, 4 });
                x.Kod = Kod(s, "masterCode", StokKoduEnCok);
                x.Miktar = Pozitif(s, "quantity");
                x.Fiyat = Negatifsiz(s, "price", true).Value;
                x.Kdv = Negatifsiz(s, "vatRate", false);
                x.Birim = Json.Metin(s, "unitCode", true);
                x.Termin = Bicim.TarihDenetle(Json.Metin(s, "dueDate", false), "dueDate");
                var isk = Negatifsiz(s, "discountRate", false);
                if (isk != null && isk.Value > 100) throw new GecersizIstek("discountRate 0-100 olmalı.");
                satirlar.Add(x);
                iskontolar.Add(isk);
                aciklamalar.Add(SatirAciklamasi(s));
            }
            var varolan = oku.Teklif(no);
            if (varolan != null) return Cevap.Ret("Bu numarada satış teklifi zaten var (logicalRef " + varolan.Ref + ").");
            string musteri;
            if (secili == null) musteri = oku.SatisMusterisiKodu(cari);
            else
            {
                // 3391-2: CORE'da seçilen kod yalnız Logo'da bu cariye bağlıysa kullanılır (Logo'daki yazımıyla); değilse teklif yazılmaz.
                musteri = oku.SatisMusterileri(cari).Kodlar.Find(k => string.Equals(k, secili, StringComparison.OrdinalIgnoreCase));
                if (musteri == null) return Cevap.Ret("CRM satış müşterisi " + secili + " Logo'da cari " + cari + " ile bağlı değil; firma kartında yeniden seçin.");
            }
            if (musteri == null) return Cevap.Ret("Cari " + cari + " CRM satış müşterisi olarak tanımlı değil (Logo validate 4208).");
            if (proje != null && oku.Proje(proje) == null) return Cevap.Ret(TeklifProjesiYok(proje));
            for (var i = 0; i < satirlar.Count; i++)
            {
                var yok = KodYoksa(satirlar[i].Tur, satirlar[i].Kod, false, i + 1);
                if (yok != null) return Cevap.Ret(yok);
            }

            var b = new AlanListesi();
            b.Ekle("SLSCUSTCODE", musteri).Ekle("TRCODE", 1).Ekle("TYP", 1).Ekle("FICHENO", no).Ekle("DATE", tarih).Ekle("ARP_CODE", cari);
            b.Ekle("SOURCEINDEX", ayar.AmbarNo).Ekle("STATUS", durum).Ekle("POFFERBEGDT", tarih);
            if (gecerlilik != null) b.Ekle("POFFERENDDT", gecerlilik);
            if (proje != null) b.Ekle(ayar.TeklifProjeAlani, proje);
            for (var i = 0; i < notlar.Count; i++) b.Ekle("GENEXP" + (i + 1), notlar[i]);
            if (d != null) b.Ekle("GENEXCTYP", 1).Ekle("LINEEXCTYP", 1).Ekle("TRCURR", d.Tur).Ekle("TRRATE", d.Kur).Ekle("REPORTRATE", d.Kur);
            var la = new List<AlanListesi>();
            decimal brut = 0;
            for (var i = 0; i < satirlar.Count; i++)
            {
                var x = satirlar[i];
                var l = new AlanListesi().Ekle("TYPE", x.Tur).Ekle("MASTER_CODE", x.Kod).Ekle("QUANTITY", x.Miktar);
                var tl = d == null ? x.Fiyat : Bicim.Yuvarla(x.Fiyat * d.Kur, 6);
                if (d != null) l.Ekle("EDT_CURR", d.Tur).Ekle("EDT_PRICE", x.Fiyat).Ekle("TRCURR", d.Tur).Ekle("TRRATE", d.Kur);
                l.Ekle("PRICE", tl);
                if (x.Kdv != null) l.Ekle("VAT", x.Kdv.Value);
                l.Ekle("UEDIT", x.Birim);
                if (x.Termin != null) l.Ekle("DUEDATE", x.Termin);
                if (iskontolar[i] != null && iskontolar[i].Value > 0) l.Ekle("DISCPER", iskontolar[i].Value);
                if (aciklamalar[i] != null) l.Ekle("LINEEXP", aciklamalar[i]);
                la.Add(l);
                brut += x.Miktar * tl;
            }
            int yeniRef;
            var h = yaz.AlanlaEkle(Nesne.SatisTeklifi, b, la, new AlanListesi().Ekle("LASTREVISION", 1), out yeniRef);
            if (h != null) return Cevap.Ret(h);

            var t = oku.Teklif(no);
            if (t == null) return Cevap.Hata(500, "Logo kaydı onayladı ama teklif SQL'de bulunamadı; işlendiği bilinmiyor.");
            var okunan = oku.TeklifSatirlari(t.Ref);
            var f = new List<string>();
            Esit(f, "satır sayısı", satirlar.Count, okunan.Count);
            Esit(f, "STATUS", durum, t.Durum);
            if (proje != null) Esit(f, "PROJECTREF kodu", proje, t.Proje);
            if (brut > 0 && t.NetToplam <= 0) f.Add("NETTOTAL 0 kaldı (ALTNR ya da satır STATUS tuzağı)");
            if (f.Count > 0) return DogrulamaTutmadi("Satış teklifi", t.Ref, f);
            return proje == null ? Cevap.Basari(t.Ref) : Cevap.Basari(t.Ref, "projectCode", t.Proje);
        }

        Cevap TeklifSatirlari(int kayit)
        {
            var t = oku.TeklifRefIle(kayit);
            if (t == null) return Cevap.Hata(404, "Offer not found");
            var refler = new List<int>();
            foreach (var s in oku.TeklifSatirlari(kayit)) refler.Add(s.Ref);
            return Cevap.Basari(kayit, "offer", Kap(kayit, null, refler));
        }

        // Teklif bağı satırdadır (OFFERREF, OFFTRANSREF); başlığa OFFER_REFERENCE yazılırsa Logo satırları sessizce atar (tuzak 10).
        // Bütün teklif satırları siparişe döndüyse teklifin STATUS'u 4 yazılır; Logo bunu kendisi yapmaz (rehber §9).
        // 3469: Logo'da iptal edilmiş teklif ya da teklif satırı siparişe çevrilmez; "hepsi döndü" hesabı iptal satırı saymaz. Logo satırın
        // ORDEREDAMOUNT'unu siparişten sonra artırmadıysa yardımcı yazar (EkoTigerAPI toOrder'daki gibi; Logo'nun kendisi artırıp artırmadığı ölçülmedi).
        Cevap SatisSiparisiAc(int teklifRef, Dictionary<string, object> g)
        {
            var no = Kod(g, "number", FisNoEnCok);
            var tarih = Bicim.TarihDenetle(Json.Metin(g, "date", true), "date");
            var durum = Secenek(g, "orderStatus", new[] { 1, 4 });
            var musteriNo = Json.Metin(g, "customerOrderNo", false);
            if (musteriNo != null && musteriNo.Length > MusteriSiparisNoEnCok) throw new GecersizIstek("customerOrderNo en çok " + MusteriSiparisNoEnCok + " karakter.");
            var notlar = NotParcalari(Json.Metin(g, "note", false));
            var govdeSatirlari = Satirlar(g, "lines");
            var t = oku.TeklifRefIle(teklifRef);
            if (t == null) return Cevap.Ret("Offer not found");
            if (t.Iptal) return Cevap.Ret("Teklif Logo'da iptal edilmiş; siparişe çevrilmez.");
            var varolan = oku.Siparis(no, 1);
            if (varolan != null) return Cevap.Ret("Bu numarada satış siparişi zaten var (logicalRef " + varolan.Ref + ").");
            var teklifSatirlari = new Dictionary<int, TeklifSatiri>();
            foreach (var s in oku.TeklifSatirlari(teklifRef)) teklifSatirlari[s.Ref] = s;

            var h0 = new AlanListesi();
            h0.Ekle("TYPE", 1).Ekle("NUMBER", no).Ekle("DATE", tarih).Ekle("ARP_CODE", t.CariKod).Ekle("SOURCE_WH", ayar.AmbarNo).Ekle("ORDER_STATUS", durum);
            var proje = ProjeKoduOku(g);
            if (proje != null) h0.Ekle("PROJECT_CODE", proje);
            if (musteriNo != null) h0.Ekle("CUST_ORD_NO", musteriNo);
            for (var i = 0; i < notlar.Count; i++) h0.Ekle("NOTES" + (i + 1), notlar[i]);
            var doviz = t.DovizTuru != 0;
            if (doviz) h0.Ekle("CURRSEL_TOTAL", 2).Ekle("CURRSEL_DETAILS", 2).Ekle("CURR_TRANSACTIN", t.DovizTuru).Ekle("TC_RATE", t.Kur).Ekle("RC_RATE", t.Kur);
            var la = new List<AlanListesi>();
            var bekleneRefler = new List<int>();
            var beklenenMiktar = new List<decimal>();
            var kullanilan = new HashSet<int>();
            for (var i = 0; i < govdeSatirlari.Count; i++)
            {
                var s = govdeSatirlari[i];
                var r = Json.Tam(s, "offerLineRef", true).Value;
                var miktar = Pozitif(s, "quantity");
                var termin = Bicim.TarihDenetle(Json.Metin(s, "dueDate", false), "dueDate");
                TeklifSatiri ts;
                if (!teklifSatirlari.TryGetValue(r, out ts)) return Cevap.Ret("Satır " + (i + 1) + ": teklif satırı " + r + " bu teklifte yok.");
                if (!kullanilan.Add(r)) return Cevap.Ret("Satır " + (i + 1) + ": aynı teklif satırı iki kez verilmiş.");
                if (ts.Iptal) return Cevap.Ret("Satır " + (i + 1) + ": teklif satırı " + r + " Logo'da iptal edilmiş; siparişe çevrilmez.");
                if (miktar > ts.Miktar - ts.SipariseDonen) return Cevap.Ret("Satır " + (i + 1) + ": miktar teklifte kalan miktarı aşıyor.");
                var l = new AlanListesi().Ekle("TYPE", ts.SatirTuru).Ekle("MASTER_CODE", ts.Kod).Ekle("QUANTITY", miktar);
                if (doviz) l.Ekle("EDT_CURR", ts.DovizTuru).Ekle("CURR_TRANSACTIN", ts.DovizTuru).Ekle("EDT_PRICE", ts.DovizFiyati).Ekle("RC_XRATE", t.Kur);
                l.Ekle("PRICE", ts.Fiyat).Ekle("DISCOUNT_RATE", ts.Iskonto).Ekle("VAT_RATE", ts.Kdv).Ekle("UNIT_CODE", ts.Birim);
                if (termin != null) l.Ekle("DUE_DATE", termin).Ekle("ORG_DUE_DATE", termin);
                var aciklama = SatirAciklamasi(s);
                if (aciklama != null) l.Ekle("TRANS_DESCRIPTION", aciklama);
                l.Ekle("OFFERREF", teklifRef).Ekle("OFFTRANSREF", r);
                la.Add(l);
                bekleneRefler.Add(r);
                beklenenMiktar.Add(miktar);
            }
            int yeniRef;
            var h = yaz.AlanlaEkle(Nesne.SatisSiparisi, h0, la, new AlanListesi(), out yeniRef);
            if (h != null) return Cevap.Ret(h);

            var b = oku.Siparis(no, 1);
            if (b == null) return Cevap.Hata(500, "Logo kaydı onayladı ama satış siparişi SQL'de bulunamadı; işlendiği bilinmiyor.");
            var okunan = oku.SiparisSatirlari(b.Ref);
            var teklifeGore = new Dictionary<int, FisSatiri>();
            foreach (var s in okunan) if (s.TeklifSatirRef > 0) teklifeGore[s.TeklifSatirRef] = s;
            var f = new List<string>();
            Esit(f, "satır sayısı", la.Count, okunan.Count);
            var refler = new List<int>();
            for (var i = 0; i < bekleneRefler.Count; i++)
            {
                FisSatiri o;
                if (!teklifeGore.TryGetValue(bekleneRefler[i], out o)) { f.Add("teklif satırı " + bekleneRefler[i] + " siparişe bağlanmadı"); continue; }
                Esit(f, "satır " + (i + 1) + " AMOUNT", beklenenMiktar[i], o.Miktar);
                refler.Add(o.Ref);
            }
            if (f.Count > 0) return DogrulamaTutmadi("Satış siparişi", b.Ref, f);

            // Sipariş yazıldı; teklif tarafındaki düzeltme siparişi geri almaz, yazılamazsa yalnız günlüğe düşer.
            var sonraki = oku.TeklifSatirlari(teklifRef);
            var donen = new Dictionary<int, AlanListesi>();
            for (var i = 0; i < bekleneRefler.Count; i++)
            {
                var once = teklifSatirlari[bekleneRefler[i]].SipariseDonen;
                var simdi = sonraki.Find(x => x.Ref == bekleneRefler[i]);
                if (simdi != null && simdi.SipariseDonen == once) donen[simdi.Ref] = new AlanListesi().Ekle("ORDEREDAMOUNT", once + beklenenMiktar[i]);
            }
            var tamami = true;
            foreach (var s in sonraki)
            {
                if (s.Iptal) continue;
                AlanListesi a;
                var d = donen.TryGetValue(s.Ref, out a) ? (decimal)a.Deger("ORDEREDAMOUNT") : s.SipariseDonen;
                if (d < s.Miktar) tamami = false;
            }
            var baslik = tamami && t.Durum != 4 ? new AlanListesi().Ekle("STATUS", 4) : new AlanListesi();
            if (donen.Count > 0 || baslik.Count > 0)
            {
                var hs = yaz.Guncelle(Nesne.SatisTeklifi, teklifRef, baslik, donen, new List<AlanListesi>());
                if (hs != null) Gunluk.Yaz("Teklif " + teklifRef + " güncellenemedi (STATUS 4 ya da ORDEREDAMOUNT): " + hs);
            }
            return Cevap.Basari(b.Ref, "order", Kap(b.Ref, no, refler));
        }

        // 4153 3 b: teklifi Logo'ya gönderilmeyen satış siparişi teklif bağı olmadan açılır. Alanlar tekliften siparişle aynı (toOrder), fiyat
        // ve kod gövdeden gelir; dövizde PRICE = EDT_PRICE * kur. Gerçek Logo'da denenmedi: canlıdan önce deneme komutu bu adımı da koşar (4153-2 C a).
        Cevap TeklifsizSatisSiparisiEkle(Dictionary<string, object> g)
        {
            var no = Kod(g, "number", FisNoEnCok);
            var tarih = Bicim.TarihDenetle(Json.Metin(g, "date", true), "date");
            var cari = Json.Metin(g, "arpCode", true);
            var durum = Secenek(g, "orderStatus", new[] { 1, 4 });
            var musteriNo = Json.Metin(g, "customerOrderNo", false);
            if (musteriNo != null && musteriNo.Length > MusteriSiparisNoEnCok) throw new GecersizIstek("customerOrderNo en çok " + MusteriSiparisNoEnCok + " karakter.");
            var notlar = NotParcalari(Json.Metin(g, "note", false));
            var d = DovizCoz(g);
            var proje = ProjeKoduOku(g);
            var satirlar = new List<SiparisSatiri>();
            var iskontolar = new List<decimal?>();
            foreach (var s in Satirlar(g, "lines"))
            {
                var x = SiparisSatiriCoz(s);
                if (x.Ref != null) throw new GecersizIstek("Yeni siparişte satır logicalRef verilmez.");
                x.Aciklama = SatirAciklamasi(s);
                var isk = Negatifsiz(s, "discountRate", false);
                if (isk != null && isk.Value > 100) throw new GecersizIstek("discountRate 0-100 olmalı.");
                satirlar.Add(x);
                iskontolar.Add(isk);
            }
            var varolan = oku.Siparis(no, 1);
            if (varolan != null) return Cevap.Ret("Bu numarada satış siparişi zaten var (logicalRef " + varolan.Ref + ").");
            if (oku.CariRef(cari) == 0) return Cevap.Ret("Cari " + cari + " Logo'da yok.");
            for (var i = 0; i < satirlar.Count; i++)
            {
                var yok = KodYoksa(satirlar[i].Tur, satirlar[i].Kod, false, i + 1);
                if (yok != null) return Cevap.Ret(yok);
            }

            var h0 = new AlanListesi();
            h0.Ekle("TYPE", 1).Ekle("NUMBER", no).Ekle("DATE", tarih).Ekle("ARP_CODE", cari).Ekle("SOURCE_WH", ayar.AmbarNo).Ekle("ORDER_STATUS", durum);
            if (proje != null) h0.Ekle("PROJECT_CODE", proje);
            if (musteriNo != null) h0.Ekle("CUST_ORD_NO", musteriNo);
            for (var i = 0; i < notlar.Count; i++) h0.Ekle("NOTES" + (i + 1), notlar[i]);
            if (d != null) h0.Ekle("CURRSEL_TOTAL", 2).Ekle("CURRSEL_DETAILS", 2).Ekle("CURR_TRANSACTIN", d.Tur).Ekle("TC_RATE", d.Kur).Ekle("RC_RATE", d.Kur);
            var la = new List<AlanListesi>();
            for (var i = 0; i < satirlar.Count; i++)
            {
                var x = satirlar[i];
                var l = new AlanListesi().Ekle("TYPE", x.Tur).Ekle("MASTER_CODE", x.Kod).Ekle("QUANTITY", x.Miktar);
                if (d != null) l.Ekle("EDT_CURR", d.Tur).Ekle("CURR_TRANSACTIN", d.Tur).Ekle("EDT_PRICE", x.Fiyat).Ekle("RC_XRATE", d.Kur);
                l.Ekle("PRICE", d == null ? x.Fiyat : Bicim.Yuvarla(x.Fiyat * d.Kur, 6));
                if (iskontolar[i] != null && iskontolar[i].Value > 0) l.Ekle("DISCOUNT_RATE", iskontolar[i].Value);
                if (x.Kdv != null) l.Ekle("VAT_RATE", x.Kdv.Value);
                l.Ekle("UNIT_CODE", x.Birim);
                if (x.Termin != null) l.Ekle("DUE_DATE", x.Termin).Ekle("ORG_DUE_DATE", x.Termin);
                if (x.Aciklama != null) l.Ekle("TRANS_DESCRIPTION", x.Aciklama);
                la.Add(l);
            }
            int yeniRef;
            var h = yaz.AlanlaEkle(Nesne.SatisSiparisi, h0, la, new AlanListesi(), out yeniRef);
            if (h != null) return Cevap.Ret(h);

            var b = oku.Siparis(no, 1);
            if (b == null) return Cevap.Hata(500, "Logo kaydı onayladı ama satış siparişi SQL'de bulunamadı; işlendiği bilinmiyor.");
            var okunan = oku.SiparisSatirlari(b.Ref);
            var f = new List<string>();
            Esit(f, "CLIENT", cari, b.CariKod);
            Esit(f, "STATUS", durum, b.Durum);
            SatirlariKarsilastir(f, satirlar, okunan);
            if (f.Count > 0) return DogrulamaTutmadi("Satış siparişi", b.Ref, f);
            return Cevap.Basari(b.Ref, "order", Kap(b.Ref, no, Refler(okunan)));
        }

        /* ---------------- Malzeme fişi: sarf 12, üretimden giriş 13, fire 11, ambar 25, sayım fazlası 50, sayım eksiği 51 (rehber §7) ---------------- */

        // Ambar fişi başlıkta tek kaynak ve hedef ambar taşır; satırdaki ambar başlıkla aynı olmalı (TMI fişi böler değil reddeder). Alan adları
        // SOURCE_WH ve DEST_WH gerçek Logo'da denenmedi. Öbür türlerde ambar alanı gelirse sessiz düşmesin diye reddedilir.
        static int[] FisAmbarlari(Dictionary<string, object> d, int tur, string yer)
        {
            if (tur != AmbarFisi)
            {
                if (d.ContainsKey("SOURCE_WH") || d.ContainsKey("DEST_WH")) throw new GecersizIstek(yer + "SOURCE_WH ve DEST_WH yalnız ambar fişinde.");
                return null;
            }
            var kaynak = Json.Tam(d, "SOURCE_WH", true).Value;
            var hedef = Json.Tam(d, "DEST_WH", true).Value;
            if (kaynak < 0 || hedef < 0) throw new GecersizIstek(yer + "ambar no eksi olamaz.");
            if (kaynak == hedef) throw new GecersizIstek(yer + "kaynak ve hedef ambar aynı.");
            return new[] { kaynak, hedef };
        }

        Cevap MalzemeFisiEkle(int tur, Dictionary<string, object> g)
        {
            if (Json.Tam(g, "TYPE", true).Value != tur) throw new GecersizIstek("TYPE uçla uyuşmuyor.");
            var no = Kod(g, "NUMBER", FisNoEnCok);
            var tarih = Bicim.TarihDenetle(Json.Metin(g, "DATE", true), "DATE");
            var saatMetni = Json.Metin(g, "TIME", false);
            var grup = Json.Tam(g, "GROUP", true).Value;
            var toplamlar = Json.Tam(g, "CURRSEL_TOTALS", true).Value;
            var proje = Json.Metin(g, "PROJECT_CODE", false);
            var ambarlar = FisAmbarlari(g, tur, "");
            var satirlar = new List<SiparisSatiri>();
            var satirAlanlari = new List<AlanListesi>();
            var ham = Satirlar(g, "TRANSACTIONS");
            for (var i = 0; i < ham.Count; i++)
            {
                var s = ham[i];
                var x = new SiparisSatiri();
                x.Kod = Kod(s, "ITEM_CODE", StokKoduEnCok);
                x.Miktar = Pozitif(s, "QUANTITY");
                x.Birim = Json.Metin(s, "UNIT_CODE", true);
                x.Aciklama = Json.Metin(s, "DESCRIPTION", false);
                var a = new AlanListesi().Ekle("ITEM_CODE", x.Kod).Ekle("QUANTITY", x.Miktar).Ekle("UNIT_CODE", x.Birim);
                a.Ekle("UNIT_CONV1", Pozitif(s, "UNIT_CONV1")).Ekle("UNIT_CONV2", Pozitif(s, "UNIT_CONV2"));
                a.Ekle("LINE_TYPE", Secenek(s, "LINE_TYPE", new[] { 0 })).Ekle("LINE_NUMBER", Json.Tam(s, "LINE_NUMBER", true).Value);
                if (x.Aciklama != null) a.Ekle("DESCRIPTION", x.Aciklama);
                var satirProje = Json.Metin(s, "PROJECT_CODE", false);
                if (satirProje != null) a.Ekle("PROJECT_CODE", satirProje);
                var satirAmbarlari = FisAmbarlari(s, tur, "Satır " + (i + 1) + ": ");
                if (satirAmbarlari != null)
                {
                    if (satirAmbarlari[0] != ambarlar[0] || satirAmbarlari[1] != ambarlar[1]) throw new GecersizIstek("Satır " + (i + 1) + ": ambarlar başlıktakiyle aynı olmalı.");
                    a.Ekle("SOURCE_WH", satirAmbarlari[0]).Ekle("DEST_WH", satirAmbarlari[1]);
                }
                a.Ekle("EU_VAT_STATUS", 4);
                satirlar.Add(x);
                satirAlanlari.Add(a);
            }
            var varolan = oku.MalzemeFisi(no, tur);
            if (varolan != null) return Cevap.Ret("Bu numarada malzeme fişi zaten var (logicalRef " + varolan.Ref + "); yeniden yazılmadı, Logo'da denetleyin.");
            for (var i = 0; i < satirlar.Count; i++)
            {
                var yok = KodYoksa(0, satirlar[i].Kod, true, i + 1);
                if (yok != null) return Cevap.Ret(yok);
            }

            var x0 = new LogoXml("MATERIAL_SLIPS", "SLIP");
            x0.Alan("TYPE", tur).Alan("NUMBER", no).Alan("DATE", tarih);
            if (saatMetni != null) x0.Alan("TIME", Bicim.LogoSaati(saatMetni, "TIME"));
            x0.Alan("GROUP", grup).Alan("CURRSEL_TOTALS", toplamlar);
            if (proje != null) x0.Alan("PROJECT_CODE", proje);
            if (ambarlar != null) x0.Alan("SOURCE_WH", ambarlar[0]).Alan("DEST_WH", ambarlar[1]);
            x0.Ac("TRANSACTIONS");
            foreach (var a in satirAlanlari) x0.Ac("TRANSACTION").Alanlar(a).Kapat();
            x0.Kapat();
            var h = yaz.XmlEkle(Nesne.MalzemeFisi, "MATERIAL_SLIPS", x0.Bitir());
            if (h != null) return Cevap.Ret(h);

            var b = oku.MalzemeFisi(no, tur);
            if (b == null) return Cevap.Hata(500, "Logo kaydı onayladı ama malzeme fişi SQL'de bulunamadı; işlendiği bilinmiyor.");
            var okunan = oku.MalzemeFisiSatirlari(b.Ref);
            var f = new List<string>();
            SatirlariKarsilastir(f, satirlar, okunan);
            return f.Count > 0 ? DogrulamaTutmadi("Malzeme fişi", b.Ref, f) : Cevap.Basari(b.Ref);
        }

        /* ---------------- Kartı kullanım dışı bırakma (2114b, ADR 0017 eki 8) ---------------- */

        // TMI bu hatayı kalıcı ret sayar (kart Logo'da yok): metin kopru.ts KART_YOK ile aynı kalmalı.
        public const string KartYok = "Card not found";

        // Kart kayıt numarasıyla bulunur; kayıttaki kartın kodu TMI'nin verdiği kodla karşılaştırılır (başka karta dokunulmaz). Kart silinmez:
        // Logo Objects ile KayitDurumuAlani = 1 yazılır, ardından SQL'den kartın kullanım dışı olduğu (ACTIVE = 1) doğrulanır. Zaten kullanım
        // dışıysa yazılmaz, başarıdır (yinelenen istek aynı sonucu verir).
        // Canlıda Logo Objects "ACTIVE" alanını tanımadı ([code=14] Alan yok, 16.11.2026): tablo sütunu ACTIVE, nesne alanı RECORD_STATUS
        // (VARSAYIM: Logo Objects kart alanlarının adlandırması; gerçek Logo'da --olc malzeme <kod> dökümüyle doğrulanır).
        public const string KayitDurumuAlani = "RECORD_STATUS";
        Cevap KartPasifeAl(string uc, string refMetni, Dictionary<string, object> g)
        {
            int kayit;
            if (!int.TryParse(refMetni, NumberStyles.None, CultureInfo.InvariantCulture, out kayit) || kayit <= 0) throw new GecersizIstek("Kayıt numarası geçersiz.");
            var kod = Kod(g, "code", StokKoduEnCok);
            var hizmet = uc != "Material";
            var kartTuru = hizmet ? HizmetKartTuru(uc == "PurchaseService") : 0;
            var k = KayittakiKart(hizmet, kayit, kartTuru);
            if (k == null) return Cevap.Hata(404, KartYok);
            if (k.Item1 != kod) return Cevap.Ret("Kayıttaki kartın kodu farklı (" + k.Item1 + "); kullanım dışı bırakılmadı.");
            if (k.Item2) return Cevap.Basari(kayit);
            var nesne = !hizmet ? Nesne.Malzeme : uc == "PurchaseService" ? Nesne.AlinanHizmet : Nesne.VerilenHizmet;
            var h = yaz.Guncelle(nesne, kayit, new AlanListesi().Ekle(KayitDurumuAlani, 1), new Dictionary<int, AlanListesi>(), new List<AlanListesi>());
            if (h != null) return Cevap.Ret(h);
            var y = KayittakiKart(hizmet, kayit, kartTuru);
            if (y == null || !y.Item2) return DogrulamaTutmadi(hizmet ? "Hizmet kartı" : "Malzeme kartı", kayit, new List<string> { "ACTIVE beklenen '1', Logo'da '" + (y == null ? "kart yok" : "0") + "'" });
            return Cevap.Basari(kayit);
        }

        // Kayıttaki kartın kodu ve kullanım dışı olup olmadığı; kart yoksa null.
        Tuple<string, bool> KayittakiKart(bool hizmet, int kayit, int kartTuru)
        {
            if (hizmet)
            {
                var h = oku.HizmetRefIle(kayit, kartTuru);
                return h == null ? null : Tuple.Create(h.Kod, h.Pasif);
            }
            var m = oku.MalzemeRefIle(kayit);
            return m == null ? null : Tuple.Create(m.Kod, m.Pasif);
        }

        // 233: TMI fişi Logo'da silip aynı numarayla yeniden açar (Logo'da satır silme yok) ve miktar sıfıra inince siler.
        // Delete Logo Objects ile; sonra SQL'den fişin gittiği doğrulanır. Gerçek Logo'da denenmedi (kurulum/logo-yardimcisi.md).
        Cevap MalzemeFisiSil(int tur, string no)
        {
            if (no.Length > FisNoEnCok) throw new GecersizIstek("Fiş numarası çok uzun.");
            var b = oku.MalzemeFisi(no, tur);
            if (b == null) return Cevap.Hata(404, "Slip not found");
            var h = yaz.Sil(Nesne.MalzemeFisi, b.Ref);
            if (h != null) return Cevap.Ret(h);
            if (oku.MalzemeFisi(no, tur) != null) return Cevap.Hata(500, "Logo silmeyi onayladı ama malzeme fişi SQL'de duruyor; işlendiği bilinmiyor.");
            return Cevap.Basari(b.Ref);
        }
    }
}
