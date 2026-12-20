using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text.RegularExpressions;

namespace LogoYardimcisi
{
    // 4172-1 (EK 1 madde 1): satış siparişi okuma. Yalnız GET, yalnız parametreli SELECT; Logo'ya yazmaz.
    // GET /api/SalesOrder/list?since=&from=&arp=   başlıklar, sayfalı (LOGICALREF imleci)
    // GET /api/SalesOrder/{no}/content             başlık, satırlar, satırın irsaliye ve fatura bağları
    // GET /api/SalesOrder/byItem/{malzemeKodu}     malzemeyi taşıyan açık satış siparişi satırları
    public interface ISatisSiparisiOkuma
    {
        List<SatisSiparisiBasligi> SatisSiparisleri(int sonGorulen, DateTime baslangic, string cariKodu, int enCok);
        // Numara yoksa null; aynı numarada birden çok satış siparişi varsa BirdenCokKayit.
        SatisSiparisiIcerigi SatisSiparisi(string no);
        List<AcikSatisSatiri> MalzemeninAcikSatislari(string malzemeKodu, int enCok);
    }

    public sealed class SatisSiparisiBasligi
    {
        public int Ref;
        public string No, BelgeNo, MusteriSiparisNo, CariKodu, OdemePlani, Proje;
        public DateTime? Tarih, Degisme;
        public int Durum, DovizTuru, Kaynak;
        public bool Iptal;
        public decimal Kur, Brut, Iskonto, Kdv, Net, DovizNet;
    }

    public sealed class SatisSiparisiIcerigi
    {
        public SatisSiparisiBasligi Baslik = new SatisSiparisiBasligi();
        public List<SatisSiparisiSatiri> Satirlar = new List<SatisSiparisiSatiri>();
    }

    public sealed class SatisSiparisiSatiri
    {
        public int Ref, SiraNo, SatirTuru;
        public string Kod, Birim;
        public decimal Miktar, Sevk, Fiyat, Tutar, Kdv;
        public bool Kapali, Iptal;
        public DateTime? Termin;
        // 4464: PRPRICE belge dövizindeki birim fiyat, PRCURR onun döviz türü; PRICE TL'dir (PRICE = PRPRICE x kur).
        public decimal? DovizFiyati, SatirKuru;
        public int? DovizTuru;
        // 4635 D1: satırın onay durumu (ORFLINE.STATUS; 1 öneri, 2 sevkedilemez, 4 sevkedilebilir). Başlıktan ayrı değişebilir.
        public int? Durum;
        public List<SatisSevkBagi> Sevkler = new List<SatisSevkBagi>();
    }

    // Satırın irsaliye bağı (STLINE.ORDTRANSREF -> STFICHE) ve irsaliyenin faturası (STFICHE.INVOICEREF -> INVOICE).
    public sealed class SatisSevkBagi
    {
        public int SatirRef, IrsaliyeRef, IrsaliyeTuru;
        public string IrsaliyeNo, FaturaNo;
        public DateTime? Tarih;
        public decimal Miktar;
    }

    public sealed class AcikSatisSatiri
    {
        public int SiparisRef, SatirRef;
        public string SiparisNo, CariKodu;
        public DateTime? Tarih, Termin;
        public decimal Miktar, Sevk;
    }

    public sealed partial class Sorgular
    {
        // Satış siparişi ORFICHE.TRCODE 1; satış irsaliyesi STFICHE.TRCODE 7, 8, satış iadesi 2, 3 (EK 1; sabit liste, parametre değil).
        public const int SatisSiparisiTuru = 1;
        public const string SatisSevkTurleri = "2, 3, 7, 8";

        public static readonly string[] SatisSiparisiDogrulanmadi =
        {
            "LG_<f>_<d>_ORFICHE.DOCODE, CUSTORDNO, GROSSTOTAL, TOTALDISCOUNTS, TOTALVAT, NETTOTAL, TRNET, SOURCEINDEX, PAYDEFREF, PROJECTREF (4172-1; EK 1 adları, canlı karşılaştırma bekliyor)",
            "LG_<f>_<d>_ORFLINE.LINENO_, SHIPPEDAMOUNT, CANCELLED, TOTAL (4172-1)",
            "LG_<f>_<d>_ORFLINE.PRPRICE, PRCURR, TRRATE (4464; EkoTigerAPI SalesController aynı kolonları okur)",
            "LG_<f>_<d>_ORFLINE.STATUS satır onay durumu 1, 2, 4 (4635 D1; kullanıcı tablosu, ölçülmedi)",
            "LG_<f>_<d>_STLINE.ORDTRANSREF satış siparişi satırına bağ; STFICHE.TRCODE 7, 8 satış irsaliyesi, 2, 3 iade (4172-1)",
        };

        string SatisBasligiSecimi()
        {
            return "SELECT O.LOGICALREF, O.FICHENO, O.DATE_, O.DOCODE, O.CUSTORDNO, O.STATUS, O.CANCELLED, O.TRCURR, O.TRRATE, O.GROSSTOTAL,"
                + " O.TOTALDISCOUNTS, O.TOTALVAT, O.NETTOTAL, O.TRNET, O.SOURCEINDEX, O.CAPIBLOCK_MODIFIEDDATE, C.CODE, P.CODE, R.CODE FROM "
                + DonemTablosu("ORFICHE") + " O LEFT JOIN " + FirmaTablosu("CLCARD") + " C ON C.LOGICALREF = O.CLIENTREF LEFT JOIN "
                + FirmaTablosu("PAYPLANS") + " P ON P.LOGICALREF = O.PAYDEFREF LEFT JOIN " + FirmaTablosu("PROJECT") + " R ON R.LOGICALREF = O.PROJECTREF"
                + " WHERE O.TRCODE = " + SatisSiparisiTuru + " AND ";
        }

        public string SatisSiparisleri()
        {
            return SatisBasligiSecimi().Replace("SELECT O.LOGICALREF", "SELECT TOP (@enCok) O.LOGICALREF")
                + "O.DATE_ >= @baslangic AND O.LOGICALREF > @son AND (@cari IS NULL OR C.CODE = @cari) ORDER BY O.LOGICALREF";
        }

        public string SatisSiparisiBasligi()
        {
            return SatisBasligiSecimi() + "O.FICHENO = @no";
        }

        public string SatisSiparisiSatirlari()
        {
            return "SELECT L.LOGICALREF, L.LINENO_, L.LINETYPE, CASE WHEN L.LINETYPE = 4 THEN S.CODE ELSE I.CODE END, L.AMOUNT, L.SHIPPEDAMOUNT, L.CLOSED,"
                + " L.CANCELLED, L.PRICE, L.TOTAL, L.VAT, L.DUEDATE, U.CODE, L.PRPRICE, L.PRCURR, L.TRRATE, L.STATUS FROM " + DonemTablosu("ORFLINE") + " L LEFT JOIN " + FirmaTablosu("ITEMS")
                + " I ON I.LOGICALREF = L.STOCKREF LEFT JOIN " + FirmaTablosu("SRVCARD") + " S ON S.LOGICALREF = L.STOCKREF LEFT JOIN " + FirmaTablosu("UNITSETL")
                + " U ON U.LOGICALREF = L.UOMREF WHERE L.ORDFICHEREF = @ref ORDER BY L.LINENO_, L.LOGICALREF";
        }

        public string SatisSiparisiSevkleri()
        {
            return "SELECT S.ORDTRANSREF, F.LOGICALREF, F.FICHENO, F.TRCODE, F.DATE_, S.AMOUNT, V.FICHENO FROM " + DonemTablosu("STLINE") + " S JOIN "
                + DonemTablosu("STFICHE") + " F ON F.LOGICALREF = S.STFICHEREF LEFT JOIN " + DonemTablosu("INVOICE") + " V ON V.LOGICALREF = F.INVOICEREF"
                + " WHERE S.ORDFICHEREF = @ref AND F.TRCODE IN (" + SatisSevkTurleri + ") ORDER BY S.LOGICALREF";
        }

        public string MalzemeninAcikSatislari()
        {
            return "SELECT TOP (@enCok) O.LOGICALREF, O.FICHENO, O.DATE_, C.CODE, L.LOGICALREF, L.AMOUNT, L.SHIPPEDAMOUNT, L.DUEDATE FROM "
                + DonemTablosu("ORFLINE") + " L JOIN " + DonemTablosu("ORFICHE") + " O ON O.LOGICALREF = L.ORDFICHEREF JOIN " + FirmaTablosu("ITEMS")
                + " I ON I.LOGICALREF = L.STOCKREF LEFT JOIN " + FirmaTablosu("CLCARD") + " C ON C.LOGICALREF = O.CLIENTREF WHERE O.TRCODE = "
                + SatisSiparisiTuru + " AND L.LINETYPE = 0 AND I.CODE = @kod AND L.CLOSED = 0 AND L.CANCELLED = 0 AND O.CANCELLED = 0"
                + " ORDER BY L.DUEDATE, O.LOGICALREF, L.LOGICALREF";
        }
    }

    public sealed partial class SqlOkuma : ISatisSiparisiOkuma
    {
        public List<SatisSiparisiBasligi> SatisSiparisleri(int sonGorulen, DateTime baslangic, string cariKodu, int enCok)
        {
            var l = new List<SatisSiparisiBasligi>();
            foreach (var s in Sorgula(q.SatisSiparisleri(), P("@enCok", enCok), P("@baslangic", baslangic), P("@son", sonGorulen),
                P("@cari", (object)cariKodu ?? DBNull.Value)))
                l.Add(SatisBasligi(s));
            return l;
        }

        public SatisSiparisiIcerigi SatisSiparisi(string no)
        {
            var b = Sorgula(q.SatisSiparisiBasligi(), P("@no", no));
            if (b.Count == 0) return null;
            if (b.Count > 1) throw new BirdenCokKayit(no);
            var x = new SatisSiparisiIcerigi();
            x.Baslik = SatisBasligi(b[0]);
            var satirlar = new Dictionary<int, SatisSiparisiSatiri>();
            foreach (var s in Sorgula(q.SatisSiparisiSatirlari(), P("@ref", x.Baslik.Ref)))
            {
                var r = new SatisSiparisiSatiri();
                r.Ref = Tam(s[0]);
                r.SiraNo = Tam(s[1]);
                r.SatirTuru = Tam(s[2]);
                r.Kod = Metin(s[3]);
                r.Miktar = Ondalik(s[4]);
                r.Sevk = Ondalik(s[5]);
                r.Kapali = Tam(s[6]) != 0;
                r.Iptal = Tam(s[7]) != 0;
                r.Fiyat = Ondalik(s[8]);
                r.Tutar = Ondalik(s[9]);
                r.Kdv = Ondalik(s[10]);
                r.Termin = TarihYa(s[11]);
                r.Birim = Metin(s[12]);
                r.DovizFiyati = OndalikYa(s[13]);
                r.DovizTuru = s[14] == null ? (int?)null : Tam(s[14]);
                r.SatirKuru = OndalikYa(s[15]);
                r.Durum = s.Length > 16 && s[16] != null ? Tam(s[16]) : (int?)null;
                x.Satirlar.Add(r);
                satirlar[r.Ref] = r;
            }
            foreach (var s in Sorgula(q.SatisSiparisiSevkleri(), P("@ref", x.Baslik.Ref)))
            {
                SatisSiparisiSatiri r;
                if (!satirlar.TryGetValue(Tam(s[0]), out r)) continue;
                var g = new SatisSevkBagi();
                g.SatirRef = r.Ref;
                g.IrsaliyeRef = Tam(s[1]);
                g.IrsaliyeNo = Metin(s[2]);
                g.IrsaliyeTuru = Tam(s[3]);
                g.Tarih = TarihYa(s[4]);
                g.Miktar = Ondalik(s[5]);
                g.FaturaNo = Metin(s[6]);
                r.Sevkler.Add(g);
            }
            return x;
        }

        public List<AcikSatisSatiri> MalzemeninAcikSatislari(string malzemeKodu, int enCok)
        {
            var l = new List<AcikSatisSatiri>();
            foreach (var s in Sorgula(q.MalzemeninAcikSatislari(), P("@enCok", enCok), P("@kod", malzemeKodu)))
            {
                var x = new AcikSatisSatiri();
                x.SiparisRef = Tam(s[0]);
                x.SiparisNo = Metin(s[1]);
                x.Tarih = TarihYa(s[2]);
                x.CariKodu = Metin(s[3]);
                x.SatirRef = Tam(s[4]);
                x.Miktar = Ondalik(s[5]);
                x.Sevk = Ondalik(s[6]);
                x.Termin = TarihYa(s[7]);
                l.Add(x);
            }
            return l;
        }

        static SatisSiparisiBasligi SatisBasligi(object[] s)
        {
            var b = new SatisSiparisiBasligi();
            b.Ref = Tam(s[0]);
            b.No = Metin(s[1]);
            b.Tarih = TarihYa(s[2]);
            b.BelgeNo = Metin(s[3]);
            b.MusteriSiparisNo = Metin(s[4]);
            b.Durum = Tam(s[5]);
            b.Iptal = Tam(s[6]) != 0;
            b.DovizTuru = Tam(s[7]);
            b.Kur = Ondalik(s[8]);
            b.Brut = Ondalik(s[9]);
            b.Iskonto = Ondalik(s[10]);
            b.Kdv = Ondalik(s[11]);
            b.Net = Ondalik(s[12]);
            b.DovizNet = Ondalik(s[13]);
            b.Kaynak = Tam(s[14]);
            b.Degisme = TarihYa(s[15]);
            b.CariKodu = Metin(s[16]);
            b.OdemePlani = Metin(s[17]);
            b.Proje = Metin(s[18]);
            return b;
        }
    }

    public sealed partial class Islemler
    {
        // Sayfa başına başlık; malzemeye göre açık satır sınırı.
        public const int SatisSiparisiSayfasi = 200, AcikSatisEnCok = 200;
        static readonly Regex SatisSiparisiIcerik = new Regex("^/api/SalesOrder/([^/]+)/content$");
        static readonly Regex SatisSiparisiMalzeme = new Regex("^/api/SalesOrder/byItem/([^/]+)$");

        partial void SatisSiparisiYollari()
        {
            EkYol((yontem, yol, sorgu, govde) =>
            {
                if (yontem != "GET") return null;
                Match m;
                if (yol == "/api/SalesOrder/list") return SatisSiparisiListesi(sorgu);
                if ((m = SatisSiparisiIcerik.Match(yol)).Success) return SatisSiparisiIcerigiOku(Coz(m, 1));
                if ((m = SatisSiparisiMalzeme.Match(yol)).Success) return MalzemeninAcikSatislariOku(Coz(m, 1));
                return null;
            });
        }

        ISatisSiparisiOkuma SatisOku()
        {
            var o = oku as ISatisSiparisiOkuma;
            if (o == null) throw new InvalidOperationException("Satış siparişi okuması bu okuyucuda yok.");
            return o;
        }

        Cevap SatisSiparisiListesi(Dictionary<string, string> sorgu)
        {
            var son = Imlec(sorgu);
            var baslangic = GunZorunlu(sorgu, "from");
            string cari;
            if (!sorgu.TryGetValue("arp", out cari) || cari.Trim() == "") cari = null;
            var l = SatisOku().SatisSiparisleri(son, baslangic, cari, SatisSiparisiSayfasi);
            var d = new List<object>();
            foreach (var b in l)
            {
                d.Add(SatisBasligiYaz(b));
                if (b.Ref > son) son = b.Ref;
            }
            var z = Sayfa(d, son, l.Count >= SatisSiparisiSayfasi);
            z["firm"] = ayar.FirmaNo;
            z["period"] = ayar.DonemNo;
            return new Cevap(200, z);
        }

        Cevap SatisSiparisiIcerigiOku(string no)
        {
            SatisSiparisiIcerigi x;
            try { x = SatisOku().SatisSiparisi(no); }
            catch (BirdenCokKayit) { return Cevap.Hata(409, "Logo'da " + no + " numaralı birden çok satış siparişi var; Logo'da numarayı tekilleştirin."); }
            if (x == null) return Cevap.Hata(404, "Order not found");
            var o = SatisBasligiYaz(x.Baslik);
            var l = new List<object>();
            foreach (var s in x.Satirlar)
            {
                var r = new Dictionary<string, object>();
                r["logicalRef"] = s.Ref;
                r["lineNo"] = s.SiraNo;
                r["type"] = s.SatirTuru;
                r["code"] = s.Kod;
                r["unitCode"] = s.Birim;
                r["quantity"] = s.Miktar;
                r["shippedQuantity"] = s.Sevk;
                r["closed"] = s.Kapali;
                r["cancelled"] = s.Iptal;
                r["price"] = s.Fiyat;
                r["currencyPrice"] = s.DovizFiyati;
                r["currencyType"] = s.DovizTuru;
                r["lineRate"] = s.SatirKuru;
                r["status"] = s.Durum;
                r["total"] = s.Tutar;
                r["vatRate"] = s.Kdv;
                r["dueDate"] = TarihMetni(s.Termin);
                var g = new List<object>();
                foreach (var b in s.Sevkler)
                {
                    var y = new Dictionary<string, object>();
                    y["dispatchRef"] = b.IrsaliyeRef;
                    y["dispatchNo"] = b.IrsaliyeNo;
                    y["dispatchType"] = b.IrsaliyeTuru;
                    y["return"] = b.IrsaliyeTuru == 2 || b.IrsaliyeTuru == 3;
                    y["date"] = TarihMetni(b.Tarih);
                    y["quantity"] = b.Miktar;
                    y["invoiceNo"] = b.FaturaNo;
                    g.Add(y);
                }
                r["dispatches"] = g;
                l.Add(r);
            }
            o["lines"] = l;
            return new Cevap(200, o);
        }

        Cevap MalzemeninAcikSatislariOku(string kod)
        {
            var d = new List<object>();
            foreach (var x in SatisOku().MalzemeninAcikSatislari(kod, AcikSatisEnCok))
            {
                var o = new Dictionary<string, object>();
                o["orderRef"] = x.SiparisRef;
                o["number"] = x.SiparisNo;
                o["date"] = TarihMetni(x.Tarih);
                o["arpCode"] = x.CariKodu;
                o["lineRef"] = x.SatirRef;
                o["quantity"] = x.Miktar;
                o["shippedQuantity"] = x.Sevk;
                o["dueDate"] = TarihMetni(x.Termin);
                d.Add(o);
            }
            return new Cevap(200, d);
        }

        static Dictionary<string, object> SatisBasligiYaz(SatisSiparisiBasligi b)
        {
            var o = new Dictionary<string, object>();
            o["logicalRef"] = b.Ref;
            o["number"] = b.No;
            o["date"] = TarihMetni(b.Tarih);
            o["docode"] = b.BelgeNo;
            o["customerOrderNo"] = b.MusteriSiparisNo;
            o["arpCode"] = b.CariKodu;
            o["status"] = b.Durum;
            o["cancelled"] = b.Iptal;
            o["currencyType"] = b.DovizTuru;
            o["rate"] = b.Kur;
            o["grossTotal"] = b.Brut;
            o["totalDiscounts"] = b.Iskonto;
            o["totalVat"] = b.Kdv;
            o["netTotal"] = b.Net;
            o["currencyNet"] = b.DovizNet;
            o["sourceIndex"] = b.Kaynak;
            o["paymentPlan"] = b.OdemePlani;
            o["project"] = b.Proje;
            o["modifiedAt"] = b.Degisme.HasValue
                ? new DateTimeOffset(DateTime.SpecifyKind(b.Degisme.Value, DateTimeKind.Local)).ToString(DilimliZaman, CultureInfo.InvariantCulture) : null;
            return o;
        }
    }
}
