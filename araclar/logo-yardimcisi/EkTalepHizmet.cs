using System;
using System.Collections.Generic;
using System.Data.SqlClient;

namespace LogoYardimcisi
{
    // 4667: talep fişinde hizmet satırı. Talep satırı türü 0 malzeme, 4 hizmet varsayıldı (sipariş satırıyla aynı; Logo'da ölçülmedi). Hizmetli
    // talep yazılmadan önce Logo'daki talep satırlarında türü 4 olup kaydı bir hizmet kartına (SRVCARD) denk gelen satır aranır; yoksa yazılmaz.
    // Yazdıktan sonra satırların türü ve kart kaydı (ITEMREF) SQL ile geri okunur.
    public sealed class TalepHizmetDenetimi
    {
        public bool Bulundu;
        // Logo'daki talep satırlarında görülen LINETYPE değerleri (en çok 20, sıralı). Sütun yoksa boş.
        public List<int> Turler = new List<int>();
    }

    public sealed class TalepSatirKarti
    {
        public int Ref;
        // LINETYPE; sütun yoksa null.
        public int? Tur;
        public int KartRef;
    }

    public interface ITalepHizmetOkuma
    {
        TalepHizmetDenetimi TalepHizmetSatiriAra();
        List<TalepSatirKarti> TalepSatirKartlari(List<int> satirRefleri);
    }

    public sealed partial class Sorgular
    {
        public static readonly string[] TalepHizmetDogrulanmadi =
        {
            "LG_<f>_<d>_DEMANDLINE.LINETYPE: talep satırı türü, 0 malzeme ve 4 hizmet varsayıldı (4667; sipariş satırı gibi). Sütun yoksa tür okunmaz",
            "LG_<f>_<d>_DEMANDLINE.ITEMREF hizmet satırında LG_<f>_SRVCARD.LOGICALREF taşır (4667; canlıda okunarak görüldü)",
            "Logo Objects doDemand satırında hizmet: LINE_TYPE 4 ve ITEM_CODE hizmet kodu (4667 VARSAYIM; ilk hizmetli talepte geri okumayla denetlenir)",
        };

        public string TalepSatirTurleri { get { return "SELECT DISTINCT TOP 20 L.LINETYPE FROM " + DonemTablosu("DEMANDLINE") + " L ORDER BY L.LINETYPE"; } }
        public string TalepHizmetSatiri
        {
            get
            {
                return "SELECT TOP 1 L.LOGICALREF FROM " + DonemTablosu("DEMANDLINE") + " L INNER JOIN " + FirmaTablosu("SRVCARD")
                    + " S ON S.LOGICALREF = L.ITEMREF WHERE L.LINETYPE = 4";
            }
        }
        public string TalepSatirKartlari { get { return "SELECT L.LOGICALREF, L.LINETYPE, L.ITEMREF FROM " + DonemTablosu("DEMANDLINE") + " L WHERE L.LOGICALREF IN ({0})"; } }
        public string TalepSatirKartlariTursuz { get { return "SELECT L.LOGICALREF, NULL, L.ITEMREF FROM " + DonemTablosu("DEMANDLINE") + " L WHERE L.LOGICALREF IN ({0})"; } }

        public IEnumerable<string> TalepHizmetSorgulari()
        {
            yield return TalepSatirTurleri;
            yield return TalepHizmetSatiri;
            yield return TalepSatirKartlari;
            yield return TalepSatirKartlariTursuz;
        }
    }

    public sealed partial class SqlOkuma : ITalepHizmetOkuma
    {
        public TalepHizmetDenetimi TalepHizmetSatiriAra()
        {
            var d = new TalepHizmetDenetimi();
            try
            {
                foreach (var s in Sorgula(q.TalepSatirTurleri)) if (s[0] != null) d.Turler.Add(Tam(s[0]));
                d.Bulundu = Sorgula(q.TalepHizmetSatiri).Count > 0;
            }
            catch (SqlException h)
            {
                // 207: LINETYPE sütunu yok; tür okunamadı, hizmet satırı yazılmaz.
                if (h.Number != 207) throw;
                d.Bulundu = false;
                d.Turler.Clear();
            }
            return d;
        }

        public List<TalepSatirKarti> TalepSatirKartlari(List<int> satirRefleri)
        {
            var l = new List<TalepSatirKarti>();
            if (satirRefleri.Count == 0) return l;
            var adlar = new List<string>();
            var p = new List<SqlParameter>();
            for (var i = 0; i < satirRefleri.Count; i++)
            {
                adlar.Add("@r" + i);
                p.Add(P("@r" + i, satirRefleri[i]));
            }
            var liste = string.Join(", ", adlar.ToArray());
            List<object[]> satirlar;
            try { satirlar = Sorgula(string.Format(q.TalepSatirKartlari, liste), p.ToArray()); }
            catch (SqlException h)
            {
                if (h.Number != 207) throw;
                var p2 = new List<SqlParameter>();
                for (var i = 0; i < satirRefleri.Count; i++) p2.Add(P("@r" + i, satirRefleri[i]));
                satirlar = Sorgula(string.Format(q.TalepSatirKartlariTursuz, liste), p2.ToArray());
            }
            var bulunan = new Dictionary<int, TalepSatirKarti>();
            foreach (var s in satirlar)
            {
                var x = new TalepSatirKarti();
                x.Ref = Tam(s[0]);
                x.Tur = s[1] == null ? (int?)null : Tam(s[1]);
                x.KartRef = s[2] == null ? 0 : Tam(s[2]);
                bulunan[x.Ref] = x;
            }
            foreach (var r in satirRefleri)
            {
                TalepSatirKarti x;
                if (bulunan.TryGetValue(r, out x)) l.Add(x);
            }
            return l;
        }
    }

    public sealed partial class Islemler
    {
        public const int TalepMalzemeSatiri = 0, TalepHizmetSatiri = 4;

        partial void TalepHizmetYollari()
        {
            EkYol(TalepHizmetYolu);
        }

        Cevap TalepHizmetYolu(string yontem, string yol, Dictionary<string, string> sorgu, string govde)
        {
            if (yontem != "GET" || yol != "/api/DemandFiche/serviceLineCheck") return null;
            var d = TalepHizmetOku().TalepHizmetSatiriAra();
            var o = new Dictionary<string, object>();
            o["found"] = d.Bulundu;
            o["seenTypes"] = d.Turler;
            return new Cevap(200, o);
        }

        ITalepHizmetOkuma TalepHizmetOku()
        {
            var t = oku as ITalepHizmetOkuma;
            if (t == null) throw new InvalidOperationException("Talep hizmet satırı okuması bu okuyucuda yok.");
            return t;
        }

        // Satır türü gövdede yoksa malzemedir (eski CORE); yalnız 0 ve 4 kabul edilir.
        static int TalepSatirTuru(Dictionary<string, object> s)
        {
            var t = Json.Tam(s, "lineType", false);
            if (t == null) return TalepMalzemeSatiri;
            if (t.Value != TalepMalzemeSatiri && t.Value != TalepHizmetSatiri) throw new GecersizIstek("lineType 0 (malzeme) ya da 4 (hizmet) olmalı.");
            return t.Value;
        }

        // Hizmetli talep yazılmadan önce: Logo'da türü 4 olup bir hizmet kartına denk gelen talep satırı yoksa ret iletisi (yazma yok).
        string TalepHizmetEngeli()
        {
            var d = TalepHizmetOku().TalepHizmetSatiriAra();
            if (d.Bulundu) return null;
            var gorulen = d.Turler.Count == 0 ? "talep satırı türü okunamadı"
                : "görülen türler: " + string.Join(", ", d.Turler.ConvertAll(x => x.ToString(System.Globalization.CultureInfo.InvariantCulture)).ToArray());
            return "Logo'daki talep satırlarında hizmet türünde (4) ve bir hizmet kartına denk gelen satır bulunamadı (" + gorulen
                + "); tür değeri doğrulanmadan hizmet satırı yazılmaz.";
        }

        // Yazdıktan sonra: her satırın türü ve kart kaydı beklenenle aynı mı (hizmette alınan hizmet kartı, malzemede malzeme kartı).
        void TalepSatirKartlariniDenetle(List<string> f, List<int> refler, List<int> turler, List<int> kartlar)
        {
            var okunan = TalepHizmetOku().TalepSatirKartlari(refler);
            if (okunan.Count != refler.Count) { f.Add("satır türü ve kartı okunamadı"); return; }
            for (var i = 0; i < refler.Count; i++)
            {
                Esit(f, "satır " + (i + 1) + " LINETYPE", turler[i], okunan[i].Tur);
                Esit(f, "satır " + (i + 1) + " ITEMREF", kartlar[i], okunan[i].KartRef);
            }
        }
    }
}
