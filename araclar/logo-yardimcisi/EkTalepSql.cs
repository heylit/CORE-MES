using System;
using System.Collections.Generic;
using System.Data.SqlClient;

namespace LogoYardimcisi
{
    // 4172-3 talep fişi SQL'i (yalnız parametreli SELECT) ve Logo Objects yazması.
    public sealed partial class Sorgular
    {
        // EkoTigerAPI'nin canlıdaki talep sorgularında geçen, bu yardımcıda henüz ölçülmemiş sütunlar ve alanlar (--olc talep-fisi ile).
        public static readonly string[] TalepDogrulanmadi =
        {
            "LG_<f>_<d>_DEMANDFICHE.DATE_, PROJECTREF; LG_<f>_<d>_DEMANDLINE.DEMANDFICHEREF, ITEMREF, AMOUNT, MEETAMNT, STATUS (4172-3 liste ve bulma)",
            "LG_<f>_<d>_DEMANDLINE satır sırası LOGICALREF ile (Logo Objects satır sırasıyla aynı varsayıldı; 4172-3 bulma)",
            "Logo Objects doDemand alanları DATE, AMOUNT, PROCURE_DATE, STATUS (başlık ve satır) Read + Post ile; STATUS değerleri 0 öneri, 1 onaylı dışında ölçülmedi (4172-3)",
        };

        string TalepBasligi()
        {
            return "SELECT H.LOGICALREF, H.FICHENO, H.DATE_, H.STATUS, PR.CODE, (SELECT COUNT(*) FROM " + DonemTablosu("DEMANDLINE")
                + " L WHERE L.DEMANDFICHEREF = H.LOGICALREF), (SELECT SUM(L.AMOUNT) FROM " + DonemTablosu("DEMANDLINE") + " L WHERE L.DEMANDFICHEREF = H.LOGICALREF) FROM "
                + DonemTablosu("DEMANDFICHE") + " H LEFT JOIN " + FirmaTablosu("PROJECT") + " PR ON PR.LOGICALREF = H.PROJECTREF ";
        }

        public string TalepNumarayla { get { return TalepBasligi().Replace("SELECT H.", "SELECT TOP 2 H.") + "WHERE H.FICHENO = @no ORDER BY H.LOGICALREF"; } }
        public string TalepKayitla { get { return TalepBasligi() + "WHERE H.LOGICALREF = @ref"; } }
        public string TalepBasliklari
        {
            get { return TalepBasligi().Replace("SELECT H.", "SELECT TOP (@enCok) H.") + "WHERE H.LOGICALREF > @son AND H.DATE_ >= @baslangic ORDER BY H.LOGICALREF"; }
        }
        public string TalepFisiSatirlari
        {
            get
            {
                return "SELECT L.LOGICALREF, I.CODE, L.AMOUNT, L.MEETAMNT, L.STATUS FROM " + DonemTablosu("DEMANDLINE") + " L LEFT JOIN " + FirmaTablosu("ITEMS")
                    + " I ON I.LOGICALREF = L.ITEMREF WHERE L.DEMANDFICHEREF = @ref ORDER BY L.LOGICALREF";
            }
        }

        public IEnumerable<string> TalepSorgulari()
        {
            yield return TalepNumarayla;
            yield return TalepKayitla;
            yield return TalepBasliklari;
            yield return TalepFisiSatirlari;
        }
    }

    public sealed partial class SqlOkuma : ITalepOkuma
    {
        static TalepBasligiKaydi TalepBasligiOku(object[] h)
        {
            var b = new TalepBasligiKaydi();
            b.Ref = Tam(h[0]);
            b.No = Metin(h[1]);
            b.Tarih = TarihYa(h[2]);
            b.Durum = Tam(h[3]);
            b.ProjeKod = Metin(h[4]);
            b.SatirSayisi = Tam(h[5]);
            b.ToplamMiktar = Ondalik(h[6]);
            return b;
        }

        public List<TalepBasligiKaydi> TalepNumarayla(string no)
        {
            var l = new List<TalepBasligiKaydi>();
            foreach (var h in Sorgula(q.TalepNumarayla, P("@no", no))) l.Add(TalepBasligiOku(h));
            return l;
        }

        public TalepBasligiKaydi TalepKayitla(int kayit)
        {
            var l = Sorgula(q.TalepKayitla, P("@ref", kayit));
            return l.Count == 0 ? null : TalepBasligiOku(l[0]);
        }

        public List<TalepSatirKaydi> TalepFisiSatirlari(int fisRef)
        {
            var l = new List<TalepSatirKaydi>();
            foreach (var s in Sorgula(q.TalepFisiSatirlari, P("@ref", fisRef)))
            {
                var x = new TalepSatirKaydi();
                x.Ref = Tam(s[0]);
                x.Kod = Metin(s[1]);
                x.Miktar = Ondalik(s[2]);
                x.Karsilanan = Ondalik(s[3]);
                x.Durum = Tam(s[4]);
                l.Add(x);
            }
            return l;
        }

        public List<TalepBasligiKaydi> TalepBasliklari(int sonGorulen, DateTime baslangic, int enCok)
        {
            var l = new List<TalepBasligiKaydi>();
            foreach (var h in Sorgula(q.TalepBasliklari, P("@son", sonGorulen), P("@baslangic", baslangic), P("@enCok", enCok))) l.Add(TalepBasligiOku(h));
            return l;
        }
    }

    public sealed partial class ComLogo : ITalepYazici
    {
        public LogoHatasi TalepGuncelle(int kayit, AlanListesi baslik, Dictionary<int, AlanListesi> satirlar, List<AlanListesi> yeniSatirlar)
        {
            return Guncelle(Nesne.TalepFisi, kayit, baslik, satirlar, yeniSatirlar);
        }
    }
}
