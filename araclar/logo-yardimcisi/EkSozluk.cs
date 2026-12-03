using System;
using System.Collections.Generic;
using System.Globalization;

namespace LogoYardimcisi
{
    // 4172-2: seçim listeleri ve kurlar (ödeme planı, masraf merkezi, döviz, günlük kur, proje). Yalnız parametreli SELECT; Logo'ya yazmaz.
    public sealed class OdemePlaniKaydi
    {
        public int Ref, IsGunu, Aktif;
        public string Kod, Ad;
        public List<OdemePlaniSatirKaydi> Satirlar = new List<OdemePlaniSatirKaydi>();
    }

    public sealed class OdemePlaniSatirKaydi
    {
        public int Sira, GunSonra, Gun, Ay, Yil, OdemeTuru, TarihTuru;
        public DateTime? KesinTarih;
    }

    public sealed class MasrafMerkeziKaydi
    {
        public int Ref, Aktif;
        public string Kod, Ad, OzelKod;
    }

    public sealed class DovizKaydi
    {
        public int Firma, Tur, Kullanimda;
        public string Kod, Ad, Simge;
    }

    public sealed class KurKaydi
    {
        public int DovizTuru;
        public DateTime Tarih;
        public decimal?[] Kurlar = new decimal?[4];
    }

    public sealed class ProjeListeKaydi
    {
        public int Ref, Aktif;
        public string Kod, Ad;
        public DateTime? Degisme;
    }

    public interface ISozlukOkuma
    {
        List<OdemePlaniKaydi> OdemePlanlari();
        List<MasrafMerkeziKaydi> MasrafMerkezleri();
        // Firma 0 (ortak) ve çalışılan firmanın döviz satırları; aynı tür ikisinde varsa ikisi de gelir.
        List<DovizKaydi> Dovizler();
        // Her döviz türü için tarihe kadarki son günlük kur satırı.
        List<KurKaydi> Kurlar(DateTime tarih);
        // LOGICALREF imleciyle sayfa; metin boş değilse kod ya da adda geçenler.
        List<ProjeListeKaydi> ProjeListesi(int sonGorulen, string metin, int enCok);
    }

    public sealed partial class Sorgular
    {
        // EK 1 madde 2 sütun adları EkoTigerAPI uç listesinden; Logo rehberinde geçmeyenler burada (VARSAYIM, ilk canlı okumada denetlenir).
        public static readonly string[] SozlukDogrulanmadi =
        {
            "LG_<f>_PAYPLANS.LOGICALREF, CODE, DEFINITION_, ACTIVE (0 kullanımda), WRKDAYS; LG_<f>_PAYLINES.PAYPLANREF, LINENO_, AFTERDAYS, DAY_, MOUNTH, YEAR_, PAYMENTTYPE, DATETYPE, ABSDATE (4172-2)",
            "LG_<f>_EMCENTER.LOGICALREF, CODE, DEFINITION_, SPECODE, ACTIVE (0 kullanımda) (4172-2)",
            "L_CURRENCYLIST.FIRMNR, CURTYPE, CURCODE, CURNAME, CURSYMBOL, CURINUSE (1 kullanımda) (4172-2)",
            "L_DAILYEXCHANGES.CRTYPE, DATE_, RATES1..RATES4: hangi sütunun alış, satış, efektif olduğu ölçülmedi; --olc kur <tarih> ile Logo ekranıyla karşılaştırılır (4172-2)",
            "LG_<f>_PROJECT.ACTIVE (0 kullanımda), CAPIBLOCK_MODIFIEDDATE (4172-2)",
        };

        public string OdemePlanlariSorgusu { get { return "SELECT LOGICALREF, CODE, DEFINITION_, ACTIVE, WRKDAYS FROM " + FirmaTablosu("PAYPLANS") + " ORDER BY LOGICALREF"; } }
        public string OdemePlaniSatirlariSorgusu
        {
            get
            {
                return "SELECT PAYPLANREF, LINENO_, AFTERDAYS, DAY_, MOUNTH, YEAR_, PAYMENTTYPE, DATETYPE, ABSDATE FROM " + FirmaTablosu("PAYLINES")
                    + " ORDER BY PAYPLANREF, LINENO_";
            }
        }
        public string MasrafMerkezleriSorgusu { get { return "SELECT LOGICALREF, CODE, DEFINITION_, SPECODE, ACTIVE FROM " + FirmaTablosu("EMCENTER") + " ORDER BY LOGICALREF"; } }
        public const string DovizlerSorgusu = "SELECT FIRMNR, CURTYPE, CURCODE, CURNAME, CURSYMBOL, CURINUSE FROM L_CURRENCYLIST WHERE FIRMNR IN (0, @firma) ORDER BY CURTYPE, FIRMNR";
        public const string KurlarSorgusu = "SELECT E.CRTYPE, E.DATE_, E.RATES1, E.RATES2, E.RATES3, E.RATES4 FROM L_DAILYEXCHANGES E"
            + " WHERE E.DATE_ = (SELECT MAX(X.DATE_) FROM L_DAILYEXCHANGES X WHERE X.CRTYPE = E.CRTYPE AND X.DATE_ <= @tarih) ORDER BY E.CRTYPE";
        public string ProjelerSorgusu
        {
            get
            {
                return "SELECT TOP (@enCok) LOGICALREF, CODE, NAME, ACTIVE, CAPIBLOCK_MODIFIEDDATE FROM " + FirmaTablosu("PROJECT")
                    + " WHERE LOGICALREF > @son AND (@desen IS NULL OR CODE LIKE @desen ESCAPE '\\' OR NAME LIKE @desen ESCAPE '\\') ORDER BY LOGICALREF";
            }
        }
    }

    public sealed partial class SqlOkuma : ISozlukOkuma
    {
        static int? SozlukTam(object o) { return o == null ? (int?)null : Convert.ToInt32(o, CultureInfo.InvariantCulture); }
        static decimal? SozlukOndalik(object o) { return o == null ? (decimal?)null : Convert.ToDecimal(o, CultureInfo.InvariantCulture); }

        public List<OdemePlaniKaydi> OdemePlanlari()
        {
            var planlar = new List<OdemePlaniKaydi>();
            var refle = new Dictionary<int, OdemePlaniKaydi>();
            foreach (var s in Sorgula(q.OdemePlanlariSorgusu))
            {
                var p = new OdemePlaniKaydi { Ref = Tam(s[0]), Kod = Metin(s[1]), Ad = Metin(s[2]), Aktif = Tam(s[3]), IsGunu = Tam(s[4]) };
                planlar.Add(p);
                refle[p.Ref] = p;
            }
            foreach (var s in Sorgula(q.OdemePlaniSatirlariSorgusu))
            {
                OdemePlaniKaydi p;
                if (!refle.TryGetValue(Tam(s[0]), out p)) continue;
                p.Satirlar.Add(new OdemePlaniSatirKaydi
                {
                    Sira = Tam(s[1]), GunSonra = Tam(s[2]), Gun = Tam(s[3]), Ay = Tam(s[4]), Yil = Tam(s[5]), OdemeTuru = Tam(s[6]), TarihTuru = Tam(s[7]),
                    KesinTarih = TarihYa(s[8]),
                });
            }
            return planlar;
        }

        public List<MasrafMerkeziKaydi> MasrafMerkezleri()
        {
            var l = new List<MasrafMerkeziKaydi>();
            foreach (var s in Sorgula(q.MasrafMerkezleriSorgusu))
                l.Add(new MasrafMerkeziKaydi { Ref = Tam(s[0]), Kod = Metin(s[1]), Ad = Metin(s[2]), OzelKod = Metin(s[3]), Aktif = Tam(s[4]) });
            return l;
        }

        public List<DovizKaydi> Dovizler()
        {
            var l = new List<DovizKaydi>();
            foreach (var s in Sorgula(Sorgular.DovizlerSorgusu, P("@firma", firma)))
                l.Add(new DovizKaydi { Firma = Tam(s[0]), Tur = Tam(s[1]), Kod = Metin(s[2]), Ad = Metin(s[3]), Simge = Metin(s[4]), Kullanimda = Tam(s[5]) });
            return l;
        }

        public List<KurKaydi> Kurlar(DateTime tarih)
        {
            var l = new List<KurKaydi>();
            foreach (var s in Sorgula(Sorgular.KurlarSorgusu, P("@tarih", tarih.Date)))
            {
                var k = new KurKaydi { DovizTuru = Tam(s[0]), Tarih = Convert.ToDateTime(s[1], CultureInfo.InvariantCulture) };
                for (var i = 0; i < 4; i++) k.Kurlar[i] = SozlukOndalik(s[2 + i]);
                l.Add(k);
            }
            return l;
        }

        public List<ProjeListeKaydi> ProjeListesi(int sonGorulen, string metin, int enCok)
        {
            var l = new List<ProjeListeKaydi>();
            object desen = string.IsNullOrEmpty(metin) ? (object)DBNull.Value : Desen(metin);
            foreach (var s in Sorgula(q.ProjelerSorgusu, P("@son", sonGorulen), P("@desen", desen), P("@enCok", enCok)))
                l.Add(new ProjeListeKaydi { Ref = Tam(s[0]), Kod = Metin(s[1]), Ad = Metin(s[2]), Aktif = Tam(s[3]), Degisme = TarihYa(s[4]) });
            return l;
        }
    }

    public sealed partial class Islemler
    {
        public const int ProjeSayfasi = 500;

        partial void SozlukYollari()
        {
            EkYol((yontem, yol, sorgu, govde) =>
            {
                if (yontem != "GET") return null;
                var s = oku as ISozlukOkuma;
                if (yol == "/api/Lookup/payplans") return s == null ? Cevap.Hata(404, "Not found") : OdemePlanlariCevabi(s);
                if (yol == "/api/Lookup/costcenters") return s == null ? Cevap.Hata(404, "Not found") : MasrafMerkezleriCevabi(s);
                if (yol == "/api/Lookup/currencies") return s == null ? Cevap.Hata(404, "Not found") : DovizlerCevabi(s);
                if (yol == "/api/Lookup/exchangeRates") return s == null ? Cevap.Hata(404, "Not found") : KurlarCevabi(s, sorgu);
                if (yol == "/api/Project/list") return s == null ? Cevap.Hata(404, "Not found") : ProjelerCevabi(s, sorgu);
                return null;
            });
        }

        static string GunMetni(DateTime? t) { return t.HasValue ? t.Value.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture) : null; }

        static Cevap OdemePlanlariCevabi(ISozlukOkuma s)
        {
            var l = new List<object>();
            foreach (var p in s.OdemePlanlari())
            {
                var satirlar = new List<object>();
                foreach (var x in p.Satirlar)
                {
                    var o = new Dictionary<string, object>();
                    o["lineNo"] = x.Sira; o["afterDays"] = x.GunSonra; o["day"] = x.Gun; o["month"] = x.Ay; o["year"] = x.Yil;
                    o["paymentType"] = x.OdemeTuru; o["dateType"] = x.TarihTuru; o["absDate"] = GunMetni(x.KesinTarih);
                    satirlar.Add(o);
                }
                var g = new Dictionary<string, object>();
                g["ref"] = p.Ref; g["code"] = p.Kod; g["name"] = p.Ad; g["active"] = p.Aktif; g["workDays"] = p.IsGunu; g["lines"] = satirlar;
                l.Add(g);
            }
            return new Cevap(200, l);
        }

        static Cevap MasrafMerkezleriCevabi(ISozlukOkuma s)
        {
            var l = new List<object>();
            foreach (var m in s.MasrafMerkezleri())
            {
                var g = new Dictionary<string, object>();
                g["ref"] = m.Ref; g["code"] = m.Kod; g["name"] = m.Ad; g["specode"] = m.OzelKod; g["active"] = m.Aktif;
                l.Add(g);
            }
            return new Cevap(200, l);
        }

        // Aynı döviz türü hem ortak (0) hem çalışılan firmada varsa firmanınki geçerlidir (sorgu firmayı sona sıralar).
        static Cevap DovizlerCevabi(ISozlukOkuma s)
        {
            var turle = new Dictionary<int, Dictionary<string, object>>();
            var sira = new List<int>();
            foreach (var d in s.Dovizler())
            {
                if (!turle.ContainsKey(d.Tur)) sira.Add(d.Tur);
                var g = new Dictionary<string, object>();
                g["type"] = d.Tur; g["code"] = d.Kod; g["name"] = d.Ad; g["symbol"] = d.Simge; g["inUse"] = d.Kullanimda;
                if (!turle.ContainsKey(d.Tur) || d.Firma != 0) turle[d.Tur] = g;
            }
            var l = new List<object>();
            foreach (var t in sira) l.Add(turle[t]);
            return new Cevap(200, l);
        }

        Cevap KurlarCevabi(ISozlukOkuma s, Dictionary<string, string> sorgu)
        {
            string m;
            DateTime tarih;
            if (!sorgu.TryGetValue("date", out m) || m == null)
                tarih = saat().Date;
            else if (!DateTime.TryParseExact(m, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out tarih))
                throw new GecersizIstek("date YYYY-MM-DD olmalı.");
            var gorulen = new HashSet<int>();
            var l = new List<object>();
            foreach (var k in s.Kurlar(tarih))
            {
                if (!gorulen.Add(k.DovizTuru)) continue;
                var g = new Dictionary<string, object>();
                g["type"] = k.DovizTuru; g["date"] = GunMetni(k.Tarih);
                g["rates"] = new List<object> { KurMetni(k.Kurlar[0]), KurMetni(k.Kurlar[1]), KurMetni(k.Kurlar[2]), KurMetni(k.Kurlar[3]) };
                l.Add(g);
            }
            return new Cevap(200, l);
        }

        // Kur metin gider: JSON sayısı CORE'da kayan noktaya düşmesin.
        static string KurMetni(decimal? k) { return k.HasValue ? k.Value.ToString(CultureInfo.InvariantCulture) : null; }

        Cevap ProjelerCevabi(ISozlukOkuma s, Dictionary<string, string> sorgu)
        {
            var since = Imlec(sorgu);
            string metin;
            sorgu.TryGetValue("q", out metin);
            metin = metin == null ? null : metin.Trim();
            if (metin != null && metin.Length > 64) throw new GecersizIstek("q en çok 64 karakter.");
            var kayitlar = s.ProjeListesi(since, metin, ProjeSayfasi);
            var l = new List<object>();
            foreach (var p in kayitlar)
            {
                var g = new Dictionary<string, object>();
                g["ref"] = p.Ref; g["code"] = p.Kod; g["name"] = p.Ad; g["active"] = p.Aktif;
                g["modified"] = p.Degisme.HasValue ? p.Degisme.Value.ToString("yyyy-MM-ddTHH:mm:ss", CultureInfo.InvariantCulture) : null;
                l.Add(g);
            }
            var c = new Dictionary<string, object>();
            c["projects"] = l;
            c["next"] = kayitlar.Count == ProjeSayfasi ? kayitlar[kayitlar.Count - 1].Ref.ToString(CultureInfo.InvariantCulture) : null;
            return new Cevap(200, c);
        }
    }
}
