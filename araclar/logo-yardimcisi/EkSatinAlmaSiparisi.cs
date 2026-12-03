using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text.RegularExpressions;

namespace LogoYardimcisi
{
    // 4172-5: satın alma siparişi (ORFICHE TRCODE 2, sorguda sabit) listesi, cariye göre liste, malzeme geçmişi ve onay durumu. Silme yoktur.
    public sealed class SatinAlmaBasligi
    {
        public int Ref;
        public string No, CariKod;
        public DateTime? Tarih;
        public int Durum, DovizTuru;
        public bool Iptal;
        public decimal Brut, Net;
    }

    public sealed class SatinAlmaGecmisSatiri
    {
        public int SiparisRef, SatirRef, Durum, DovizTuru;
        public string SiparisNo, CariKod, Birim;
        public DateTime? Tarih;
        public bool Iptal, Kapali;
        public decimal Miktar, Sevk, Fiyat;
    }

    public interface ISatinAlmaSiparisiOkuma
    {
        // Kayıt sırasıyla sonGorulen'den sonrası, baslangic gününden eski gelmez; cariKod null değilse yalnız o cari.
        List<SatinAlmaBasligi> SatinAlmaBasliklari(string cariKod, int sonGorulen, DateTime baslangic, int enCok);
        // Malzemeyi taşıyan sipariş satırları, en yeni önce (tarih, kayıt), en çok enCok.
        List<SatinAlmaGecmisSatiri> SatinAlmaGecmisi(string malzemeKod, DateTime baslangic, int enCok);
    }

    public sealed partial class Islemler
    {
        public const int SatinAlmaSayfasi = 500, SatinAlmaGecmisiEnCok = 100;
        // ORDER_STATUS: 1 öneri, 4 sevk edilebilir (onaylı); AddRich ve UpdateRich'in yazdığı değerler. Ötekiler --olc satin-alma-siparisi ile.
        public static readonly int[] SatinAlmaDurumlari = { 1, 4 };

        static readonly Regex SatinAlmaCarisi = new Regex("^/api/PurchaseOrder/byArp/([^/]+)$");
        static readonly Regex SatinAlmaDurumYolu = new Regex("^/api/PurchaseOrder/([^/]+)/status$");

        partial void SatinAlmaSiparisiYollari()
        {
            EkYol(SatinAlmaYolu);
        }

        Cevap SatinAlmaYolu(string yontem, string yol, Dictionary<string, string> sorgu, string govde)
        {
            Match m;
            if (yontem == "GET")
            {
                if (yol == "/api/PurchaseOrder/list") return SatinAlmaListesi(null, sorgu);
                if (yol == "/api/PurchaseOrder/history") return SatinAlmaGecmisiOku(sorgu);
                if ((m = SatinAlmaCarisi.Match(yol)).Success) return SatinAlmaListesi(Coz(m, 1), sorgu);
            }
            else if (yontem == "POST")
            {
                if ((m = SatinAlmaDurumYolu.Match(yol)).Success) return SatinAlmaDurumYaz(Coz(m, 1), Json.Nesne(govde));
            }
            return null;
        }

        ISatinAlmaSiparisiOkuma SatinAlmaOku()
        {
            var t = oku as ISatinAlmaSiparisiOkuma;
            if (t == null) throw new InvalidOperationException("Satın alma siparişi okuması bu okuyucuda yok.");
            return t;
        }

        Cevap SatinAlmaListesi(string cari, Dictionary<string, string> sorgu)
        {
            if (cari != null && cari.Length > 50) throw new GecersizIstek("Cari kodu çok uzun.");
            var son = Imlec(sorgu);
            var l = SatinAlmaOku().SatinAlmaBasliklari(cari, son, GunZorunlu(sorgu, "from"), SatinAlmaSayfasi);
            var d = new List<object>();
            foreach (var b in l)
            {
                var o = new Dictionary<string, object>();
                o["logicalRef"] = b.Ref;
                o["number"] = b.No;
                o["date"] = TarihMetni(b.Tarih);
                o["arpCode"] = b.CariKod;
                o["status"] = b.Durum;
                o["cancelled"] = b.Iptal;
                o["currencyType"] = b.DovizTuru;
                o["grossTotal"] = b.Brut;
                o["netTotal"] = b.Net;
                d.Add(o);
                if (b.Ref > son) son = b.Ref;
            }
            return new Cevap(200, Sayfa(d, son, l.Count >= SatinAlmaSayfasi));
        }

        Cevap SatinAlmaGecmisiOku(Dictionary<string, string> sorgu)
        {
            string kod;
            if (!sorgu.TryGetValue("item", out kod) || kod == null || kod.Trim() == "" || kod.Length > StokKoduEnCok)
                throw new GecersizIstek("item 1-" + StokKoduEnCok + " karakter malzeme kodu olmalı.");
            var l = new List<object>();
            foreach (var x in SatinAlmaOku().SatinAlmaGecmisi(kod, GunZorunlu(sorgu, "from"), SatinAlmaGecmisiEnCok))
            {
                var o = new Dictionary<string, object>();
                o["orderRef"] = x.SiparisRef;
                o["number"] = x.SiparisNo;
                o["date"] = TarihMetni(x.Tarih);
                o["arpCode"] = x.CariKod;
                o["status"] = x.Durum;
                o["cancelled"] = x.Iptal;
                o["lineRef"] = x.SatirRef;
                o["amount"] = x.Miktar;
                o["shippedAmount"] = x.Sevk;
                o["unitCode"] = x.Birim;
                o["price"] = x.Fiyat;
                o["currencyType"] = x.DovizTuru;
                o["closed"] = x.Kapali;
                l.Add(o);
            }
            return new Cevap(200, l);
        }

        // Yalnız ORDER_STATUS (Read + başlık + Post); satırlara dokunulmaz. İptal siparişe yazılmaz. Sonra SQL'den STATUS okunur.
        Cevap SatinAlmaDurumYaz(string no, Dictionary<string, object> g)
        {
            if (no.Length > FisNoEnCok) throw new GecersizIstek("Fiş numarası çok uzun.");
            var durum = Json.Tam(g, "status", true).Value;
            if (Array.IndexOf(SatinAlmaDurumlari, durum) < 0)
                throw new GecersizIstek("status 1 (öneri) ya da 4 (sevk edilebilir) olmalı; öteki değerler ölçülmedi.");
            var b = oku.Siparis(no, 2);
            if (b == null) return Cevap.Ret("Order not found");
            if (b.Iptal) return Cevap.Ret("Sipariş Logo'da iptal edilmiş; durumu değiştirilmez.");
            if (b.Durum == durum) return Cevap.Basari(b.Ref);
            var h = yaz.Guncelle(Nesne.SatinAlmaSiparisi, b.Ref, new AlanListesi().Ekle("ORDER_STATUS", durum), new Dictionary<int, AlanListesi>(), new List<AlanListesi>());
            if (h != null) return Cevap.Ret(h);
            var s = oku.SiparisRefIle(b.Ref, 2);
            if (s == null || s.Durum != durum)
                return DogrulamaTutmadi("Sipariş durumu", b.Ref, new List<string> { "STATUS beklenen '" + durum + "', Logo'da '" + (s == null ? "sipariş yok" : s.Durum.ToString(CultureInfo.InvariantCulture)) + "'" });
            return Cevap.Basari(b.Ref);
        }
    }

    public sealed partial class Sorgular
    {
        public static readonly string[] SatinAlmaDogrulanmadi =
        {
            "LG_<f>_<d>_ORFICHE.GROSSTOTAL; LG_<f>_<d>_ORFLINE.SHIPPEDAMOUNT (EkoTigerAPI'de var, bu yardımcıda ölçülmedi; 4172-5)",
            "ORFICHE.STATUS'un Logo Objects ORDER_STATUS ile aynı değer olduğu (1 öneri, 4 sevk edilebilir; --olc satin-alma-siparisi ile; 4172-5)",
        };

        string SatinAlmaBasligiMetni()
        {
            return "SELECT TOP (@enCok) O.LOGICALREF, O.FICHENO, O.DATE_, C.CODE, O.STATUS, O.CANCELLED, O.TRCURR, O.GROSSTOTAL, O.NETTOTAL FROM " + DonemTablosu("ORFICHE")
                + " O LEFT JOIN " + FirmaTablosu("CLCARD") + " C ON C.LOGICALREF = O.CLIENTREF WHERE O.TRCODE = 2 AND O.LOGICALREF > @son AND O.DATE_ >= @baslangic";
        }

        public string SatinAlmaBasliklari { get { return SatinAlmaBasligiMetni() + " ORDER BY O.LOGICALREF"; } }
        public string SatinAlmaCariBasliklari { get { return SatinAlmaBasligiMetni() + " AND C.CODE = @kod ORDER BY O.LOGICALREF"; } }
        public string SatinAlmaGecmisi
        {
            get
            {
                return "SELECT TOP (@enCok) O.LOGICALREF, O.FICHENO, O.DATE_, C.CODE, O.STATUS, O.CANCELLED, L.LOGICALREF, L.AMOUNT, L.SHIPPEDAMOUNT, U.CODE, L.PRICE, O.TRCURR, L.CLOSED FROM "
                    + DonemTablosu("ORFLINE") + " L JOIN " + DonemTablosu("ORFICHE") + " O ON O.LOGICALREF = L.ORDFICHEREF JOIN " + FirmaTablosu("ITEMS")
                    + " I ON I.LOGICALREF = L.STOCKREF LEFT JOIN " + FirmaTablosu("CLCARD") + " C ON C.LOGICALREF = O.CLIENTREF LEFT JOIN " + FirmaTablosu("UNITSETL")
                    + " U ON U.LOGICALREF = L.UOMREF WHERE O.TRCODE = 2 AND L.LINETYPE = 0 AND I.CODE = @kod AND O.DATE_ >= @baslangic ORDER BY O.DATE_ DESC, L.LOGICALREF DESC";
            }
        }

        public IEnumerable<string> SatinAlmaSorgulari()
        {
            yield return SatinAlmaBasliklari;
            yield return SatinAlmaCariBasliklari;
            yield return SatinAlmaGecmisi;
        }
    }

    public sealed partial class SqlOkuma : ISatinAlmaSiparisiOkuma
    {
        public List<SatinAlmaBasligi> SatinAlmaBasliklari(string cariKod, int sonGorulen, DateTime baslangic, int enCok)
        {
            var p = new List<System.Data.SqlClient.SqlParameter> { P("@son", sonGorulen), P("@baslangic", baslangic), P("@enCok", enCok) };
            if (cariKod != null) p.Add(P("@kod", cariKod));
            var l = new List<SatinAlmaBasligi>();
            foreach (var h in Sorgula(cariKod == null ? q.SatinAlmaBasliklari : q.SatinAlmaCariBasliklari, p.ToArray()))
            {
                var b = new SatinAlmaBasligi();
                b.Ref = Tam(h[0]);
                b.No = Metin(h[1]);
                b.Tarih = TarihYa(h[2]);
                b.CariKod = Metin(h[3]);
                b.Durum = Tam(h[4]);
                b.Iptal = Tam(h[5]) != 0;
                b.DovizTuru = Tam(h[6]);
                b.Brut = Ondalik(h[7]);
                b.Net = Ondalik(h[8]);
                l.Add(b);
            }
            return l;
        }

        public List<SatinAlmaGecmisSatiri> SatinAlmaGecmisi(string malzemeKod, DateTime baslangic, int enCok)
        {
            var l = new List<SatinAlmaGecmisSatiri>();
            foreach (var h in Sorgula(q.SatinAlmaGecmisi, P("@kod", malzemeKod), P("@baslangic", baslangic), P("@enCok", enCok)))
            {
                var x = new SatinAlmaGecmisSatiri();
                x.SiparisRef = Tam(h[0]);
                x.SiparisNo = Metin(h[1]);
                x.Tarih = TarihYa(h[2]);
                x.CariKod = Metin(h[3]);
                x.Durum = Tam(h[4]);
                x.Iptal = Tam(h[5]) != 0;
                x.SatirRef = Tam(h[6]);
                x.Miktar = Ondalik(h[7]);
                x.Sevk = Ondalik(h[8]);
                x.Birim = Metin(h[9]);
                x.Fiyat = Ondalik(h[10]);
                x.DovizTuru = Tam(h[11]);
                x.Kapali = Tam(h[12]) != 0;
                l.Add(x);
            }
            return l;
        }
    }
}
