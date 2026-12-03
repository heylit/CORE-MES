using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text.RegularExpressions;

namespace LogoYardimcisi
{
    // 4172-7: tek malzeme kartının birim seti satırları ve ambar başına eldeki miktarı, istenince (toplu stok okumasının tek kartlık hâli).
    public sealed class BirimSatiriKaydi
    {
        public string Kod, Ad;
        public bool AnaBirim;
        public decimal Carpan1, Carpan2;
        public int Sira;
    }

    public sealed class AmbarStokKaydi
    {
        public int AmbarNo;
        public decimal Miktar;
    }

    public interface IMalzemeAnlikOkuma
    {
        // Kart yoksa null; kart var, birim seti yoksa boş liste.
        List<BirimSatiriKaydi> MalzemeBirimleri(string kod);
        // Kart yoksa null; ambar satırı yoksa boş liste. INVENNO -1 (bütün ambarların toplamı) gelmez.
        List<AmbarStokKaydi> MalzemeStogu(string kod);
    }

    public sealed partial class Sorgular
    {
        public static readonly string[] MalzemeAnlikDogrulanmadi =
        {
            "LG_<f>_UNITSETL.CODE, NAME, MAINUNIT (1 ana birim), CONVFACT1, CONVFACT2, LINENR ve ITEMS.UNITSETREF -> UNITSETL.UNITSETREF (4172-7)",
        };

        public string MalzemeBirimleriSorgusu
        {
            get
            {
                return "SELECT L.CODE, L.NAME, L.MAINUNIT, L.CONVFACT1, L.CONVFACT2, L.LINENR FROM " + FirmaTablosu("ITEMS") + " I JOIN " + FirmaTablosu("UNITSETL")
                    + " L ON L.UNITSETREF = I.UNITSETREF WHERE I.LOGICALREF = @ref ORDER BY L.LINENR";
            }
        }
        public string MalzemeStoguSorgusu
        {
            get { return "SELECT T.INVENNO, T.ONHAND FROM " + DonemTablosu("GNTOTST") + " T WHERE T.STOCKREF = @ref AND T.INVENNO >= 0 ORDER BY T.INVENNO"; }
        }
    }

    public sealed partial class SqlOkuma : IMalzemeAnlikOkuma
    {
        public List<BirimSatiriKaydi> MalzemeBirimleri(string kod)
        {
            var r = MalzemeRef(kod);
            if (r == 0) return null;
            var l = new List<BirimSatiriKaydi>();
            foreach (var s in Sorgula(q.MalzemeBirimleriSorgusu, P("@ref", r)))
                l.Add(new BirimSatiriKaydi { Kod = Metin(s[0]), Ad = Metin(s[1]), AnaBirim = Bayrak(s[2]), Carpan1 = Ondalik(s[3]), Carpan2 = Ondalik(s[4]), Sira = Tam(s[5]) });
            return l;
        }

        public List<AmbarStokKaydi> MalzemeStogu(string kod)
        {
            var r = MalzemeRef(kod);
            if (r == 0) return null;
            var l = new List<AmbarStokKaydi>();
            foreach (var s in Sorgula(q.MalzemeStoguSorgusu, P("@ref", r)))
                l.Add(new AmbarStokKaydi { AmbarNo = Tam(s[0]), Miktar = Ondalik(s[1]) });
            return l;
        }
    }

    public sealed partial class Islemler
    {
        static readonly Regex MalzemeAnlik = new Regex("^/api/Material/([^/]+)/(units|stock)$");

        partial void MalzemeAnlikYollari()
        {
            EkYol((yontem, yol, sorgu, govde) =>
            {
                Match m;
                if (yontem != "GET" || !(m = MalzemeAnlik.Match(yol)).Success) return null;
                var o = oku as IMalzemeAnlikOkuma;
                if (o == null) return Cevap.Hata(404, "Not found");
                var kod = Coz(m, 1);
                return m.Groups[2].Value == "units" ? BirimlerCevabi(o.MalzemeBirimleri(kod)) : StokCevabi(o.MalzemeStogu(kod));
            });
        }

        static string MiktarMetni(decimal d) { return d.ToString(CultureInfo.InvariantCulture); }

        static Cevap BirimlerCevabi(List<BirimSatiriKaydi> l)
        {
            if (l == null) return Cevap.Hata(404, "Item not found");
            var c = new List<object>();
            foreach (var b in l)
            {
                var g = new Dictionary<string, object>();
                g["code"] = b.Kod; g["name"] = b.Ad; g["mainUnit"] = b.AnaBirim; g["convFact1"] = MiktarMetni(b.Carpan1); g["convFact2"] = MiktarMetni(b.Carpan2);
                g["lineNr"] = b.Sira;
                c.Add(g);
            }
            return new Cevap(200, c);
        }

        static Cevap StokCevabi(List<AmbarStokKaydi> l)
        {
            if (l == null) return Cevap.Hata(404, "Item not found");
            var c = new List<object>();
            foreach (var s in l)
            {
                var g = new Dictionary<string, object>();
                g["warehouseNr"] = s.AmbarNo; g["onHand"] = MiktarMetni(s.Miktar);
                c.Add(g);
            }
            return new Cevap(200, c);
        }
    }
}
