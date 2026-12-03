using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text.RegularExpressions;

namespace LogoYardimcisi
{
    // 4172-4 (EK 1 madde 3): satış teklifi ve siparişinde değişiklik ve durum, silmesiz. Yazma yalnız Logo Objects (Read + değişiklik + Post),
    // her yazmadan sonra SQL ile geri okunur. Sevk ya da faturası olan sipariş satırı ve siparişe dönmüş teklif satırı değişmez.
    // POST /api/SalesOffer/{ref}/status     { status: 0 öneri | 1 onay bekliyor | 2 onaylanmadı | 4 onaylandı }
    // GET  /api/SalesOffer/{ref}/editable   ve  GET /api/SalesOrder/{ref}/editable
    // PUT  /api/SalesOffer/{ref}            ve  PUT /api/SalesOrder/{ref}
    // POST /api/SalesOrder/{ref}/cancel     başlık CANCELLED (DOĞRULANMADI: --olc satis-siparisi ile ölçülür)
    public interface ISatisDegisiklikOkuma
    {
        // Kayıt numarasıyla satış siparişi (başlık, satırlar, sevk bağları); yoksa null.
        SatisSiparisiIcerigi SatisSiparisiRefIle(int kayit);
    }

    public sealed partial class Sorgular
    {
        public static readonly string[] SatisDegisiklikDogrulanmadi =
        {
            "Logo Objects satış teklifi STATUS: 0 öneri, 1 onay bekliyor, 2 onaylanmadı, 4 onaylandı (EK 1; EkoTigerAPI'de Logo ekranıyla doğrulanmış, bu yardımcıda ölçülmedi)",
            "Logo Objects satış siparişi başlık CANCELLED ve satır ORDER_CLOSED alanları (4172-4; --olc satis-siparisi ile ölçülür)",
        };

        public string SatisSiparisiRefIle()
        {
            return SatisBasligiSecimi() + "O.LOGICALREF = @ref";
        }
    }

    public sealed partial class SqlOkuma : ISatisDegisiklikOkuma
    {
        public SatisSiparisiIcerigi SatisSiparisiRefIle(int kayit)
        {
            var b = Sorgula(q.SatisSiparisiRefIle(), P("@ref", kayit));
            return b.Count == 0 ? null : SatisSiparisi(SatisBasligi(b[0]).No);
        }
    }

    public sealed partial class Islemler
    {
        static readonly int[] TeklifDurumlari = { 0, 1, 2, 4 };
        static readonly Regex TeklifDurumu = new Regex("^/api/SalesOffer/([0-9]+)/status$");
        static readonly Regex TeklifDegisir = new Regex("^/api/SalesOffer/([0-9]+)/editable$");
        static readonly Regex TeklifKaydi = new Regex("^/api/SalesOffer/([0-9]+)$");
        static readonly Regex SatisDegisir = new Regex("^/api/SalesOrder/([0-9]+)/editable$");
        static readonly Regex SatisKaydi = new Regex("^/api/SalesOrder/([0-9]+)$");
        static readonly Regex SatisIptali = new Regex("^/api/SalesOrder/([0-9]+)/cancel$");

        partial void SatisDegisiklikYollari()
        {
            EkYol((yontem, yol, sorgu, govde) =>
            {
                Match m;
                if (yontem == "GET")
                {
                    if ((m = TeklifDegisir.Match(yol)).Success) return TeklifDegistirilebilirMi(RefCoz(m));
                    if ((m = SatisDegisir.Match(yol)).Success) return SatisDegistirilebilirMi(RefCoz(m));
                }
                else if (yontem == "POST")
                {
                    if ((m = TeklifDurumu.Match(yol)).Success) return TeklifDurumuYaz(RefCoz(m), Json.Nesne(govde));
                    if ((m = SatisIptali.Match(yol)).Success) return SatisSiparisiIptal(RefCoz(m));
                }
                else if (yontem == "PUT")
                {
                    if ((m = TeklifKaydi.Match(yol)).Success) return TeklifGuncelle(RefCoz(m), Json.Nesne(govde));
                    if ((m = SatisKaydi.Match(yol)).Success) return SatisSiparisiGuncelle(RefCoz(m), Json.Nesne(govde));
                }
                return null;
            });
        }

        ISatisDegisiklikOkuma DegisiklikOku()
        {
            var o = oku as ISatisDegisiklikOkuma;
            if (o == null) throw new InvalidOperationException("Satış siparişi okuması bu okuyucuda yok.");
            return o;
        }

        /* ---------------- teklif ---------------- */

        Cevap TeklifDurumuYaz(int kayit, Dictionary<string, object> g)
        {
            var durum = Secenek(g, "status", TeklifDurumlari);
            var t = oku.TeklifRefIle(kayit);
            if (t == null) return Cevap.Hata(404, "Offer not found");
            if (t.Iptal) return Cevap.Ret("Teklif Logo'da iptal edilmiş; durumu değişmez.");
            if (t.Durum == durum) return Cevap.Basari(kayit);
            var h = yaz.Guncelle(Nesne.SatisTeklifi, kayit, new AlanListesi().Ekle("STATUS", durum), new Dictionary<int, AlanListesi>(), new List<AlanListesi>());
            if (h != null) return Cevap.Ret(h);
            var s = oku.TeklifRefIle(kayit);
            var f = new List<string>();
            Esit(f, "STATUS", durum, s == null ? (object)null : s.Durum);
            return f.Count > 0 ? DogrulamaTutmadi("Teklif durumu", kayit, f) : Cevap.Basari(kayit);
        }

        // Siparişe dönmüş (ORDEREDAMOUNT > 0) ya da iptal satır değişmez.
        static string TeklifSatiriKilidi(TeklifSatiri s)
        {
            if (s.Iptal) return "Logo'da iptal edilmiş";
            if (s.SipariseDonen > 0) return "siparişe dönmüş";
            return null;
        }

        Cevap TeklifDegistirilebilirMi(int kayit)
        {
            var t = oku.TeklifRefIle(kayit);
            if (t == null) return Cevap.Hata(404, "Offer not found");
            var satirlar = new List<KeyValuePair<int, string>>();
            foreach (var s in oku.TeklifSatirlari(kayit)) satirlar.Add(new KeyValuePair<int, string>(s.Ref, TeklifSatiriKilidi(s)));
            return new Cevap(200, Degistirilebilirlik(t.Iptal ? "Teklif Logo'da iptal edilmiş." : null, satirlar));
        }

        static Dictionary<string, object> Degistirilebilirlik(string baslikNedeni, List<KeyValuePair<int, string>> satirlar)
        {
            var l = new List<object>();
            var kilitli = 0;
            foreach (var s in satirlar)
            {
                var r = new Dictionary<string, object>();
                r["logicalRef"] = s.Key;
                r["editable"] = s.Value == null;
                r["reason"] = s.Value;
                if (s.Value != null) kilitli++;
                l.Add(r);
            }
            var o = new Dictionary<string, object>();
            o["editable"] = baslikNedeni == null;
            o["reason"] = baslikNedeni ?? (kilitli > 0 ? kilitli + " satır değiştirilemez." : null);
            o["lines"] = l;
            return o;
        }

        sealed class TeklifSatirDegisikligi
        {
            public int? Ref;
            public int Tur;
            public string Kod, Birim, Termin, Aciklama;
            public decimal Miktar, Fiyat;
            public decimal? Kdv, Iskonto;
        }

        // Var olan satır kendi kayıt numarasıyla eşlenir; gövdede olmayan teklif satırı Logo'dan silinmez, gönderim reddedilir.
        // Kilitli satır gövdede aynen (kod, miktar, fiyat) kalmalıdır. Cari ve döviz değişmez.
        Cevap TeklifGuncelle(int kayit, Dictionary<string, object> g)
        {
            var tarih = Bicim.TarihDenetle(Json.Metin(g, "date", false), "date");
            var gecerlilik = Bicim.TarihDenetle(Json.Metin(g, "validUntil", false), "validUntil");
            var notVar = g.ContainsKey("note");
            var notlar = NotParcalari(Json.Metin(g, "note", false));
            var d = DovizCoz(g);
            var satirlar = new List<TeklifSatirDegisikligi>();
            foreach (var s in Satirlar(g, "lines"))
            {
                var x = new TeklifSatirDegisikligi();
                x.Ref = Json.Tam(s, "logicalRef", false);
                x.Tur = Secenek(s, "type", new[] { 0, 4 });
                x.Kod = Kod(s, "masterCode", StokKoduEnCok);
                x.Miktar = Pozitif(s, "quantity");
                x.Fiyat = Negatifsiz(s, "price", true).Value;
                x.Kdv = Negatifsiz(s, "vatRate", false);
                x.Birim = Json.Metin(s, "unitCode", true);
                x.Termin = Bicim.TarihDenetle(Json.Metin(s, "dueDate", false), "dueDate");
                x.Iskonto = Negatifsiz(s, "discountRate", false);
                if (x.Iskonto != null && x.Iskonto.Value > 100) throw new GecersizIstek("discountRate 0-100 olmalı.");
                x.Aciklama = SatirAciklamasi(s);
                satirlar.Add(x);
            }

            var t = oku.TeklifRefIle(kayit);
            if (t == null) return Cevap.Hata(404, "Offer not found");
            if (t.Iptal) return Cevap.Ret("Teklif Logo'da iptal edilmiş; değiştirilmez.");
            if (t.DovizTuru != (d == null ? 0 : d.Tur)) return Cevap.Ret("Döviz türü değişikliği Logo'ya yazılmaz; Logo'da elle düzeltin.");
            var mevcut = new Dictionary<int, TeklifSatiri>();
            foreach (var s in oku.TeklifSatirlari(kayit)) mevcut[s.Ref] = s;

            var degisen = new Dictionary<int, AlanListesi>();
            var yeniler = new List<AlanListesi>();
            var govdedeki = new HashSet<int>();
            for (var i = 0; i < satirlar.Count; i++)
            {
                var x = satirlar[i];
                var yok = KodYoksa(x.Tur, x.Kod, false, i + 1);
                if (yok != null) return Cevap.Ret(yok);
                var tl = d == null ? x.Fiyat : Bicim.Yuvarla(x.Fiyat * d.Kur, 6);
                if (x.Ref == null)
                {
                    yeniler.Add(TeklifSatirAlanlari(x, d, tl, true));
                    continue;
                }
                TeklifSatiri m;
                if (!mevcut.TryGetValue(x.Ref.Value, out m)) return Cevap.Ret("Satır " + (i + 1) + ": Logo satırı " + x.Ref + " bu teklifte yok.");
                if (!govdedeki.Add(x.Ref.Value)) return Cevap.Ret("Satır " + (i + 1) + ": aynı Logo satırı iki kez verilmiş.");
                var kilit = TeklifSatiriKilidi(m);
                var ayni = m.Kod == x.Kod && m.Miktar == x.Miktar && m.Fiyat == tl;
                if (kilit != null)
                {
                    if (!ayni) return Cevap.Ret("Satır " + (i + 1) + ": Logo satırı " + x.Ref + " " + kilit + "; değiştirilemez.");
                    continue;
                }
                degisen[x.Ref.Value] = TeklifSatirAlanlari(x, d, tl, false);
            }
            foreach (var m in mevcut.Values)
                if (!m.Iptal && !govdedeki.Contains(m.Ref))
                    return Cevap.Ret("Logo satırı " + m.Ref + " gövdede yok; Logo'da teklif satırı silinmez.");
            var baslik = new AlanListesi();
            if (tarih != null) baslik.Ekle("DATE", tarih);
            if (gecerlilik != null) baslik.Ekle("POFFERENDDT", gecerlilik);
            if (notVar) for (var i = 0; i < NotParcaSayisi; i++) baslik.Ekle("GENEXP" + (i + 1), i < notlar.Count ? notlar[i] : "");
            if (baslik.Count == 0 && degisen.Count == 0 && yeniler.Count == 0) return Cevap.Basari(kayit);
            var h = yaz.Guncelle(Nesne.SatisTeklifi, kayit, baslik, degisen, yeniler);
            if (h != null) return Cevap.Ret(h);

            var sonra = oku.TeklifSatirlari(kayit);
            var sonraRef = new Dictionary<int, TeklifSatiri>();
            foreach (var s in sonra) sonraRef[s.Ref] = s;
            var f = new List<string>();
            Esit(f, "satır sayısı", mevcut.Count + yeniler.Count, sonra.Count);
            foreach (var x in satirlar)
            {
                if (x.Ref == null || !degisen.ContainsKey(x.Ref.Value)) continue;
                TeklifSatiri o;
                if (!sonraRef.TryGetValue(x.Ref.Value, out o)) { f.Add("satır " + x.Ref + " kayboldu"); continue; }
                Esit(f, "satır " + x.Ref + " kod", x.Kod, o.Kod);
                Esit(f, "satır " + x.Ref + " AMOUNT", x.Miktar, o.Miktar);
            }
            return f.Count > 0 ? DogrulamaTutmadi("Teklif değişikliği", kayit, f) : Cevap.Basari(kayit);
        }

        // TeklifEkle ile aynı alan adları (tuzak 9: satıra STATUS yazılmaz).
        static AlanListesi TeklifSatirAlanlari(TeklifSatirDegisikligi x, Doviz d, decimal tl, bool yeni)
        {
            var l = new AlanListesi();
            if (yeni) l.Ekle("TYPE", x.Tur);
            l.Ekle("MASTER_CODE", x.Kod).Ekle("QUANTITY", x.Miktar);
            if (d != null) l.Ekle("EDT_CURR", d.Tur).Ekle("EDT_PRICE", x.Fiyat).Ekle("TRCURR", d.Tur).Ekle("TRRATE", d.Kur);
            l.Ekle("PRICE", tl);
            if (x.Kdv != null) l.Ekle("VAT", x.Kdv.Value);
            l.Ekle("UEDIT", x.Birim);
            if (x.Termin != null) l.Ekle("DUEDATE", x.Termin);
            if (x.Iskonto != null) l.Ekle("DISCPER", x.Iskonto.Value);
            if (x.Aciklama != null) l.Ekle("LINEEXP", x.Aciklama);
            return l;
        }

        /* ---------------- satış siparişi ---------------- */

        // Sevk edilmiş, irsaliyeye ya da faturaya bağlı satır değişmez; kapalı ve iptal satır da değişmez.
        static string SatisSatiriKilidi(SatisSiparisiSatiri s)
        {
            if (s.Iptal) return "Logo'da iptal edilmiş";
            if (s.Kapali) return "Logo'da kapalı";
            foreach (var b in s.Sevkler) if (b.FaturaNo != null) return "faturalanmış";
            if (s.Sevk > 0 || s.Sevkler.Count > 0) return "sevk edilmiş";
            return null;
        }

        Cevap SatisDegistirilebilirMi(int kayit)
        {
            var x = DegisiklikOku().SatisSiparisiRefIle(kayit);
            if (x == null) return Cevap.Hata(404, "Order not found");
            var satirlar = new List<KeyValuePair<int, string>>();
            foreach (var s in x.Satirlar) satirlar.Add(new KeyValuePair<int, string>(s.Ref, SatisSatiriKilidi(s)));
            return new Cevap(200, Degistirilebilirlik(x.Baslik.Iptal ? "Sipariş Logo'da iptal edilmiş." : null, satirlar));
        }

        // Var olan satır kendi kayıt numarasıyla eşlenir. Kapatılacak satır closeLines'ta açıkça verilir (ORDER_CLOSED, silinmez);
        // ne lines'ta ne closeLines'ta olan değiştirilebilir satır varsa ret: Logo'da elle eklenmiş ya da önceki gönderimin eklediği satır
        // sessizce kapanmaz. Kilitli satır gövdede aynen kalmalı ya da hiç verilmemelidir. Cari ve döviz değişmez.
        Cevap SatisSiparisiGuncelle(int kayit, Dictionary<string, object> g)
        {
            var tarih = Bicim.TarihDenetle(Json.Metin(g, "date", false), "date");
            int? durum = g.ContainsKey("orderStatus") ? Secenek(g, "orderStatus", new[] { 1, 4 }) : (int?)null;
            var d = DovizCoz(g);
            var satirlar = new List<SiparisSatiri>();
            foreach (var s in Satirlar(g, "lines")) satirlar.Add(SiparisSatiriCoz(s));
            var kapatilacak = g.ContainsKey("closeLines") ? Json.TamListe(g, "closeLines") : new List<int>();

            var x = DegisiklikOku().SatisSiparisiRefIle(kayit);
            if (x == null) return Cevap.Hata(404, "Order not found");
            if (x.Baslik.Iptal) return Cevap.Ret("Sipariş Logo'da iptal edilmiş; değiştirilmez.");
            if (x.Baslik.DovizTuru != (d == null ? 0 : d.Tur)) return Cevap.Ret("Döviz türü değişikliği Logo'ya yazılmaz; Logo'da elle düzeltin.");
            var mevcut = new Dictionary<int, SatisSiparisiSatiri>();
            foreach (var s in x.Satirlar) mevcut[s.Ref] = s;

            var degisen = new Dictionary<int, AlanListesi>();
            var yeniler = new List<AlanListesi>();
            var govdedeki = new HashSet<int>();
            for (var i = 0; i < satirlar.Count; i++)
            {
                var s = satirlar[i];
                var yok = KodYoksa(s.Tur, s.Kod, false, i + 1);
                if (yok != null) return Cevap.Ret(yok);
                if (s.Ref == null)
                {
                    yeniler.Add(SiparisSatiriAlanlari(s, d, true));
                    continue;
                }
                SatisSiparisiSatiri m;
                if (!mevcut.TryGetValue(s.Ref.Value, out m)) return Cevap.Ret("Satır " + (i + 1) + ": Logo satırı " + s.Ref + " bu siparişte yok.");
                if (!govdedeki.Add(s.Ref.Value)) return Cevap.Ret("Satır " + (i + 1) + ": aynı Logo satırı iki kez verilmiş.");
                var kilit = SatisSatiriKilidi(m);
                var tl = d == null ? s.Fiyat : Bicim.Yuvarla(s.Fiyat * d.Kur, 6);
                if (kilit != null)
                {
                    if (m.Kod != s.Kod || m.Miktar != s.Miktar || m.Fiyat != tl) return Cevap.Ret("Satır " + (i + 1) + ": Logo satırı " + s.Ref + " " + kilit + "; değiştirilemez.");
                    continue;
                }
                degisen[s.Ref.Value] = SiparisSatiriAlanlari(s, d, false, m.Birim);
            }
            var kapanan = new List<int>();
            foreach (var r in kapatilacak)
            {
                SatisSiparisiSatiri m;
                if (!mevcut.TryGetValue(r, out m)) return Cevap.Ret("Kapatılacak Logo satırı " + r + " bu siparişte yok.");
                if (govdedeki.Contains(r) || kapanan.Contains(r)) return Cevap.Ret("Logo satırı " + r + " hem kapatılacak hem başka yerde verilmiş.");
                var kilit = SatisSatiriKilidi(m);
                if (kilit != null) return Cevap.Ret("Logo satırı " + r + " " + kilit + "; kapatılamaz.");
                degisen[r] = new AlanListesi().Ekle("ORDER_CLOSED", 1);
                kapanan.Add(r);
            }
            foreach (var m in x.Satirlar)
            {
                if (govdedeki.Contains(m.Ref) || kapanan.Contains(m.Ref) || SatisSatiriKilidi(m) != null) continue;
                return Cevap.Ret("Logo satırı " + m.Ref + " gövdede yok; kapatılacaksa closeLines'ta verilmeli.");
            }
            var baslik = new AlanListesi();
            if (tarih != null) baslik.Ekle("DATE", tarih);
            if (durum != null && durum.Value != x.Baslik.Durum) baslik.Ekle("ORDER_STATUS", durum.Value);
            if (baslik.Count == 0 && degisen.Count == 0 && yeniler.Count == 0) return Cevap.Basari(kayit);
            var h = yaz.Guncelle(Nesne.SatisSiparisi, kayit, baslik, degisen, yeniler);
            if (h != null) return Cevap.Ret(h);

            var sonra = oku.SiparisSatirlari(kayit);
            var sonraRef = new Dictionary<int, FisSatiri>();
            foreach (var s in sonra) sonraRef[s.Ref] = s;
            var f = new List<string>();
            Esit(f, "satır sayısı", x.Satirlar.Count + yeniler.Count, sonra.Count);
            foreach (var s in satirlar)
            {
                if (s.Ref == null || !degisen.ContainsKey(s.Ref.Value)) continue;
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
            if (durum != null)
            {
                var b = oku.SiparisRefIle(kayit, 1);
                Esit(f, "ORDER_STATUS", durum.Value, b == null ? (object)null : b.Durum);
            }
            return f.Count > 0 ? DogrulamaTutmadi("Satış siparişi değişikliği", kayit, f) : Cevap.Basari(kayit);
        }

        // İptal: silme yerine başlık CANCELLED (satın almadaki cancel gibi). Sevk edilmiş satırı olan sipariş iptal edilmez. Yinelenen iptal zararsızdır.
        Cevap SatisSiparisiIptal(int kayit)
        {
            var x = DegisiklikOku().SatisSiparisiRefIle(kayit);
            if (x == null) return Cevap.Hata(404, "Order not found");
            if (x.Baslik.Iptal) return Cevap.Basari(kayit);
            foreach (var s in x.Satirlar)
            {
                var kilit = SatisSatiriKilidi(s);
                if (kilit == "sevk edilmiş" || kilit == "faturalanmış") return Cevap.Ret("Logo satırı " + s.Ref + " " + kilit + "; sipariş iptal edilmez, kalan satırları kapatın.");
            }
            var h = yaz.Guncelle(Nesne.SatisSiparisi, kayit, new AlanListesi().Ekle("CANCELLED", 1), new Dictionary<int, AlanListesi>(), new List<AlanListesi>());
            if (h != null) return Cevap.Ret(h);
            var y = DegisiklikOku().SatisSiparisiRefIle(kayit);
            return y != null && y.Baslik.Iptal ? Cevap.Basari(kayit) : DogrulamaTutmadi("Satış siparişi iptali", kayit, new List<string> { "CANCELLED 1 olmadı" });
        }
    }
}
