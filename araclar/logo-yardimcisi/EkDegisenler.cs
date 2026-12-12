using System;
using System.Collections.Generic;
using System.Globalization;

namespace LogoYardimcisi
{
    // 4419 S5: belge başlıklarının "değişenler" okuması ve satış teklifi listesi. Yalnız GET, yalnız parametreli SELECT; Logo'ya yazmaz.
    // GET /api/DemandFiche/changed, /api/PurchaseOrder/changed, /api/SalesOrder/changed, /api/SalesOffer/changed ?after=&since=&from=
    //   (değişme zamanı, kayıt) sırası; after değişme zamanı (dilimli ya da UTC ISO), since o zamandaki son kayıt; iptal edilenler de gelir.
    // GET /api/SalesOffer/list?since=&from=   kayıt sırası (LOGICALREF imleci).
    // Zarf { firm, period, data, next } (fatura deseni); satırlar içerik okumasıyla gelir, burada yok. Sözleşme sunucu/moduller/logo/degisen-sozlesmesi.ts.
    public sealed class DegisenBelgeBasligi
    {
        public int Ref, Durum;
        public string No, CariKodu, CariAdi;
        public DateTime? Tarih, Degisme;
        public int? DovizTuru;
        public decimal? Net;
        public bool Iptal;
    }

    public interface IDegisenOkuma
    {
        // tur: Sorgular.DegisenTurleri anahtarlarından biri. sonra yardımcının (Logo sunucusunun) yerel saatidir.
        List<DegisenBelgeBasligi> DegisenBelgeler(string tur, DateTime sonra, int sonRef, DateTime baslangic, int enCok);
        List<DegisenBelgeBasligi> SatisTeklifleri(int sonGorulen, DateTime baslangic, int enCok);
    }

    public sealed partial class Islemler
    {
        public const int DegisenSayfasi = 200;

        // Yol -> tür adı (CORE logo_ayna tür adlarıyla aynı).
        static readonly Dictionary<string, string> DegisenYollari = new Dictionary<string, string>(StringComparer.Ordinal)
        {
            { "/api/DemandFiche/changed", "satin-alma-talebi" },
            { "/api/PurchaseOrder/changed", "satin-alma-siparisi" },
            { "/api/SalesOrder/changed", "satis-siparisi" },
            { "/api/SalesOffer/changed", "satis-teklifi" },
        };

        partial void DegisenYollariKur()
        {
            EkYol(DegisenYolu);
        }

        Cevap DegisenYolu(string yontem, string yol, Dictionary<string, string> sorgu, string govde)
        {
            if (yontem != "GET") return null;
            string tur;
            if (DegisenYollari.TryGetValue(yol, out tur)) return DegisenBelgeler(tur, sorgu);
            if (yol == "/api/SalesOffer/list") return SatisTeklifListesi(sorgu);
            return null;
        }

        IDegisenOkuma DegisenOku()
        {
            var t = oku as IDegisenOkuma;
            if (t == null) throw new InvalidOperationException("Değişen belge okuması bu okuyucuda yok.");
            return t;
        }

        Cevap DegisenBelgeler(string tur, Dictionary<string, string> sorgu)
        {
            string m;
            DateTimeOffset sonra;
            if (!sorgu.TryGetValue("after", out m) || !DateTimeOffset.TryParse(m, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out sonra) || m.IndexOf('T') < 0)
                throw new GecersizIstek("after ISO zaman olmalı.");
            var son = Imlec(sorgu);
            var l = DegisenOku().DegisenBelgeler(tur, sonra.ToLocalTime().DateTime, son, GunZorunlu(sorgu, "from"), DegisenSayfasi);
            return new Cevap(200, DegisenSayfasiYaz(l, son));
        }

        Cevap SatisTeklifListesi(Dictionary<string, string> sorgu)
        {
            var son = Imlec(sorgu);
            var l = DegisenOku().SatisTeklifleri(son, GunZorunlu(sorgu, "from"), DegisenSayfasi);
            return new Cevap(200, DegisenSayfasiYaz(l, son));
        }

        // next yalnız sayfa doluyken son satırın kaydıdır; değişenlerde CORE imleci (modifiedAt, logicalRef) son satırdan alır.
        Dictionary<string, object> DegisenSayfasiYaz(List<DegisenBelgeBasligi> l, int son)
        {
            var d = new List<object>();
            foreach (var b in l)
            {
                var o = new Dictionary<string, object>();
                o["logicalRef"] = b.Ref;
                o["number"] = b.No;
                o["date"] = TarihMetni(b.Tarih);
                o["arpCode"] = b.CariKodu;
                o["arpName"] = b.CariAdi;
                o["currencyType"] = b.DovizTuru;
                o["netAmount"] = b.Net;
                o["status"] = b.Durum;
                o["cancelled"] = b.Iptal;
                o["modifiedAt"] = b.Degisme.HasValue
                    ? new DateTimeOffset(DateTime.SpecifyKind(b.Degisme.Value, DateTimeKind.Local)).ToString(DilimliZaman, CultureInfo.InvariantCulture) : null;
                d.Add(o);
                son = b.Ref;
            }
            var z = Sayfa(d, son, l.Count >= DegisenSayfasi);
            z["firm"] = ayar.FirmaNo;
            z["period"] = ayar.DonemNo;
            return z;
        }
    }

    public sealed partial class Sorgular
    {
        // Tür -> başlık tablosu ve koşulu. Satış teklifi firma tablosudur (dönemsiz); öteki üçü dönem tablosu. Tür kodları sabittir, parametre değil.
        public static readonly string[] DegisenTurleri = { "satin-alma-talebi", "satin-alma-siparisi", "satis-siparisi", "satis-teklifi" };

        public static readonly string[] DegisenDogrulanmadi =
        {
            "LG_<f>_<d>_ORFICHE, LG_<f>_<d>_DEMANDFICHE ve LG_<f>_PURCHOFFER: CAPIBLOCK_MODIFIEDDATE (irsaliye ve faturadaki gibi her değişiklikte yazıldığı varsayıldı; 4419 S5)",
            "LG_<f>_PURCHOFFER.TRCODE 1 satış teklifi, NETTOTAL, TRCURR, STATUS (BelgeAraTeklif ile aynı varsayım; 4419 S5)",
            "LG_<f>_<d>_DEMANDFICHE iptal sütunu okunmaz (cancelled hep false; BelgeAraTalep ile aynı); talep iptali STATUS'tan izlenir (4419 S5)",
        };

        string DegisenBasligi(string tur)
        {
            const string alanlar = "H.LOGICALREF, H.FICHENO, H.DATE_, C.CODE, C.DEFINITION_, H.TRCURR, H.NETTOTAL, H.STATUS, H.CANCELLED, H.CAPIBLOCK_MODIFIEDDATE FROM ";
            var cari = " H LEFT JOIN " + FirmaTablosu("CLCARD") + " C ON C.LOGICALREF = H.CLIENTREF WHERE ";
            switch (tur)
            {
                case "satin-alma-talebi":
                    return "SELECT TOP (@enCok) H.LOGICALREF, H.FICHENO, H.DATE_, NULL, NULL, NULL, NULL, H.STATUS, 0, H.CAPIBLOCK_MODIFIEDDATE FROM "
                        + DonemTablosu("DEMANDFICHE") + " H WHERE H.DATE_ >= @baslangic AND ";
                case "satin-alma-siparisi":
                    return "SELECT TOP (@enCok) " + alanlar + DonemTablosu("ORFICHE") + cari + "H.TRCODE = 2 AND H.DATE_ >= @baslangic AND ";
                case "satis-siparisi":
                    return "SELECT TOP (@enCok) " + alanlar + DonemTablosu("ORFICHE") + cari + "H.TRCODE = " + SatisSiparisiTuru + " AND H.DATE_ >= @baslangic AND ";
                case "satis-teklifi":
                    return "SELECT TOP (@enCok) " + alanlar + FirmaTablosu("PURCHOFFER") + cari + "H.TRCODE = 1 AND H.DATE_ >= @baslangic AND ";
            }
            throw new ArgumentException("Bilinmeyen tür: " + tur);
        }

        public string DegisenBelgeler(string tur)
        {
            return DegisenBasligi(tur)
                + "(H.CAPIBLOCK_MODIFIEDDATE > @sonra OR (H.CAPIBLOCK_MODIFIEDDATE = @sonra AND H.LOGICALREF > @son)) ORDER BY H.CAPIBLOCK_MODIFIEDDATE, H.LOGICALREF";
        }

        public string SatisTeklifListesi { get { return DegisenBasligi("satis-teklifi") + "H.LOGICALREF > @son ORDER BY H.LOGICALREF"; } }

        public IEnumerable<string> DegisenSorgulari()
        {
            foreach (var t in DegisenTurleri) yield return DegisenBelgeler(t);
            yield return SatisTeklifListesi;
        }
    }

    public sealed partial class SqlOkuma : IDegisenOkuma
    {
        static DegisenBelgeBasligi DegisenBasligiOku(object[] h)
        {
            var b = new DegisenBelgeBasligi();
            b.Ref = Tam(h[0]);
            b.No = Metin(h[1]);
            b.Tarih = TarihYa(h[2]);
            b.CariKodu = Metin(h[3]);
            b.CariAdi = Metin(h[4]);
            b.DovizTuru = h[5] == null ? (int?)null : Tam(h[5]);
            b.Net = h[6] == null ? (decimal?)null : Ondalik(h[6]);
            b.Durum = Tam(h[7]);
            b.Iptal = Tam(h[8]) != 0;
            b.Degisme = TarihYa(h[9]);
            return b;
        }

        public List<DegisenBelgeBasligi> DegisenBelgeler(string tur, DateTime sonra, int sonRef, DateTime baslangic, int enCok)
        {
            var l = new List<DegisenBelgeBasligi>();
            foreach (var h in Sorgula(q.DegisenBelgeler(tur), P("@sonra", sonra), P("@son", sonRef), P("@baslangic", baslangic), P("@enCok", enCok)))
                l.Add(DegisenBasligiOku(h));
            return l;
        }

        public List<DegisenBelgeBasligi> SatisTeklifleri(int sonGorulen, DateTime baslangic, int enCok)
        {
            var l = new List<DegisenBelgeBasligi>();
            foreach (var h in Sorgula(q.SatisTeklifListesi, P("@son", sonGorulen), P("@baslangic", baslangic), P("@enCok", enCok)))
                l.Add(DegisenBasligiOku(h));
            return l;
        }
    }
}
