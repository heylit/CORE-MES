using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text.RegularExpressions;

namespace LogoYardimcisi
{
    // 4172-3: talep fişi bulma, liste, güncelleme ve durum. Silme yoktur (DELETE dilime gelmez).
    public sealed class TalepBasligiKaydi
    {
        public int Ref;
        public string No;
        public DateTime? Tarih;
        public int Durum;
        public string ProjeKod;
        public int SatirSayisi;
        public decimal ToplamMiktar;
    }

    public sealed class TalepSatirKaydi
    {
        public int Ref;
        public string Kod;
        public decimal Miktar;
        public decimal Karsilanan;
        public int Durum;
        // 4667: LINETYPE (0 malzeme, 4 hizmet); sütun okunamadıysa null.
        public int? Tur;
    }

    public interface ITalepOkuma
    {
        // FICHENO ile eşleşen başlıklar (en çok 2: ikinci varsa numara tek değildir).
        List<TalepBasligiKaydi> TalepNumarayla(string no);
        TalepBasligiKaydi TalepKayitla(int kayit);
        // Satırlar kayıt sırasıyla (Logo'nun satır sırası; AddRich cevabındaki lineNo sırası ile aynı varsayılır).
        List<TalepSatirKaydi> TalepFisiSatirlari(int fisRef);
        // Kayıt sırasıyla sonGorulen'den sonrası, baslangic gününden eski gelmez.
        List<TalepBasligiKaydi> TalepBasliklari(int sonGorulen, DateTime baslangic, int enCok);
    }

    // Read(ref) + başlık + satır (INTERNAL_REFERENCE ile eşlenir) + AppendLine + Post; ComLogo'da doDemand nesnesiyle.
    public interface ITalepYazici
    {
        LogoHatasi TalepGuncelle(int kayit, AlanListesi baslik, Dictionary<int, AlanListesi> satirlar, List<AlanListesi> yeniSatirlar);
    }

    public sealed partial class Islemler
    {
        public const int TalepSayfasi = 500;
        // Ölçülen değerler: AddRich'in yazdığı 0 (öneri) ve 1 (onaylı). Ötekiler (ör. kapalı) --olc talep-fisi ile ölçülünce eklenir (FARK.md).
        public static readonly int[] TalepDurumlari = { 0, 1 };
        // Logo Objects doDemand alan adları XML etiketleriyle aynı varsayıldı (DOĞRULANMADI; --olc talep-fisi alan dökümüyle).
        public const string TalepMiktarAlani = "AMOUNT", TalepTerminAlani = "PROCURE_DATE", TalepDurumAlani = "STATUS", TalepTarihAlani = "DATE";

        static readonly Regex TalepBulYolu = new Regex("^/api/DemandFiche/find/([^/]+)$");
        static readonly Regex TalepDurumYolu = new Regex("^/api/DemandFiche/([^/]+)/status$");

        partial void TalepYollari()
        {
            EkYol(TalepYolu);
        }

        Cevap TalepYolu(string yontem, string yol, Dictionary<string, string> sorgu, string govde)
        {
            Match m;
            if (yontem == "GET")
            {
                if (yol == "/api/DemandFiche/list") return TalepListesi(sorgu);
                if ((m = TalepBulYolu.Match(yol)).Success) return TalepBulOku(Coz(m, 1));
            }
            else if (yontem == "POST")
            {
                if (yol == "/api/DemandFiche/UpdateRich") return TalepGuncelleYaz(Json.Nesne(govde));
                if ((m = TalepDurumYolu.Match(yol)).Success) return TalepDurumYaz(Coz(m, 1), Json.Nesne(govde));
            }
            return null;
        }

        ITalepOkuma TalepOku()
        {
            var t = oku as ITalepOkuma;
            if (t == null) throw new InvalidOperationException("Talep okuması bu okuyucuda yok.");
            return t;
        }

        ITalepYazici TalepYaz()
        {
            var t = yaz as ITalepYazici;
            if (t == null) throw new InvalidOperationException("Talep yazması bu yazıcıda yok.");
            return t;
        }

        static object TalepSatirNesnesi(TalepSatirKaydi s, int sira)
        {
            var o = new Dictionary<string, object>();
            o["logicalRef"] = s.Ref;
            o["lineNo"] = sira;
            o["itemCode"] = s.Kod;
            o["lineType"] = s.Tur;
            o["amount"] = s.Miktar;
            o["meetAmount"] = s.Karsilanan;
            o["status"] = s.Durum;
            return o;
        }

        // Sonucu bilinmeyen talep gönderimi bununla okunur: varsa kayıt ve satırları (CORE satırları lineNo sırasıyla eşler).
        // Yoksa 404 değil 200 { found: false }: eski yardımcının bilinmeyen yol 404'ü "talep yok" sanılıp talep ikinci kez açılmasın.
        Cevap TalepBulOku(string no)
        {
            if (no.Length > FisNoEnCok) throw new GecersizIstek("Fiş numarası çok uzun.");
            var t = TalepOku();
            var l = t.TalepNumarayla(no);
            var o = new Dictionary<string, object>();
            o["found"] = l.Count > 0;
            if (l.Count == 0) return new Cevap(200, o);
            if (l.Count > 1) return Cevap.Hata(409, "Bu numarada birden çok talep fişi var; hangisi olduğu bilinmiyor.");
            var b = l[0];
            o["logicalRef"] = b.Ref;
            o["number"] = b.No;
            o["date"] = TarihMetni(b.Tarih);
            o["status"] = b.Durum;
            o["projectCode"] = b.ProjeKod;
            var satirlar = new List<object>();
            var s = t.TalepFisiSatirlari(b.Ref);
            for (var i = 0; i < s.Count; i++) satirlar.Add(TalepSatirNesnesi(s[i], i + 1));
            o["lines"] = satirlar;
            return new Cevap(200, o);
        }

        Cevap TalepListesi(Dictionary<string, string> sorgu)
        {
            var son = Imlec(sorgu);
            var l = TalepOku().TalepBasliklari(son, GunZorunlu(sorgu, "from"), TalepSayfasi);
            var d = new List<object>();
            foreach (var b in l)
            {
                var o = new Dictionary<string, object>();
                o["logicalRef"] = b.Ref;
                o["number"] = b.No;
                o["date"] = TarihMetni(b.Tarih);
                o["status"] = b.Durum;
                o["projectCode"] = b.ProjeKod;
                o["lineCount"] = b.SatirSayisi;
                o["totalAmount"] = b.ToplamMiktar;
                d.Add(o);
                if (b.Ref > son) son = b.Ref;
            }
            return new Cevap(200, Sayfa(d, son, l.Count >= TalepSayfasi));
        }

        // Read + değişiklik + Post. Gövdede Logo'daki her satır bulunur (silme yok); karşılanmış satır (MEETAMNT > 0) değişmez;
        // satırın malzemesi değişmez (yeni satır eklenir). Yeni satır fişin durumuyla açılır. Sonra SQL ile satır sayısı ve miktarlar okunur.
        Cevap TalepGuncelleYaz(Dictionary<string, object> g)
        {
            var kayit = Json.Tam(g, "logicalRef", true).Value;
            var no = Kod(g, "number", FisNoEnCok);
            var tarih = Bicim.TarihDenetle(Json.Metin(g, "date", false), "date");
            var istenen = new List<TalepKalemi>();
            foreach (var s in Satirlar(g, "lines")) istenen.Add(TalepKalemiCoz(s));

            var t = TalepOku();
            var b = t.TalepKayitla(kayit);
            if (b == null) return Cevap.Ret("Demand not found");
            if (b.No != no) return Cevap.Ret("Talep numarası Logo'dakiyle uyuşmuyor.");
            var mevcut = t.TalepFisiSatirlari(kayit);
            var mevcutRef = new Dictionary<int, TalepSatirKaydi>();
            foreach (var s in mevcut) mevcutRef[s.Ref] = s;

            var degisen = new Dictionary<int, AlanListesi>();
            var yeniler = new List<AlanListesi>();
            var yeniKalemler = new List<TalepKalemi>();
            var govdedeki = new HashSet<int>();
            for (var i = 0; i < istenen.Count; i++)
            {
                var k = istenen[i];
                var yok = KodYoksa(k.Tur, k.Kod, true, i + 1);
                if (yok != null) return Cevap.Ret(yok);
                if (k.Ref == null)
                {
                    var a = new AlanListesi().Ekle("ITEM_CODE", k.Kod).Ekle(TalepMiktarAlani, k.Miktar).Ekle("UNIT_CODE", k.Birim).Ekle("UNIT_CONV1", 1).Ekle("UNIT_CONV2", 1)
                        .Ekle("MEET_TYPE", 0).Ekle("LINE_TYPE", k.Tur).Ekle(TalepDurumAlani, b.Durum).Ekle("USER_NAME", TalepKullanicisi);
                    if (k.Termin != null) a.Ekle(TalepTerminAlani, k.Termin);
                    yeniler.Add(a);
                    yeniKalemler.Add(k);
                    continue;
                }
                TalepSatirKaydi m;
                if (!mevcutRef.TryGetValue(k.Ref.Value, out m)) return Cevap.Ret("Satır " + (i + 1) + ": Logo satırı " + k.Ref + " bu talepte yok.");
                if (!govdedeki.Add(k.Ref.Value)) return Cevap.Ret("Satır " + (i + 1) + ": aynı Logo satırı iki kez verilmiş.");
                if (m.Kod != k.Kod) return Cevap.Ret("Satır " + (i + 1) + ": Logo satırının malzemesi değiştirilmez; yeni satır ekleyin.");
                if (m.Karsilanan > 0)
                {
                    if (m.Miktar != k.Miktar) return Cevap.Ret("Satır " + (i + 1) + ": karşılanmış talep satırı Logo'da değiştirilmez.");
                    continue;
                }
                if (m.Miktar == k.Miktar && k.Termin == null) continue;
                var d = new AlanListesi().Ekle(TalepMiktarAlani, k.Miktar);
                if (k.Termin != null) d.Ekle(TalepTerminAlani, k.Termin);
                degisen[k.Ref.Value] = d;
            }
            foreach (var m in mevcut)
                if (!govdedeki.Contains(m.Ref)) return Cevap.Ret("Logo satırı " + m.Ref + " gövdede yok; talep satırı Logo'da silinmez.");
            var baslik = new AlanListesi();
            if (tarih != null) baslik.Ekle(TalepTarihAlani, tarih);
            if (baslik.Count == 0 && degisen.Count == 0 && yeniler.Count == 0) return Cevap.Basari(kayit);
            // 4667: yeni hizmet satırı AddRich'teki gibi önce Logo'da türü 4 olan hizmet satırı görülmeden yazılmaz.
            var yeniHizmet = yeniKalemler.Exists(x => x.Tur == TalepHizmetSatiri);
            if (yeniHizmet)
            {
                var engel = TalepHizmetEngeli();
                if (engel != null) return Cevap.Ret(engel);
            }
            var h = TalepYaz().TalepGuncelle(kayit, baslik, degisen, yeniler);
            if (h != null) return Cevap.Ret(h);

            var sonra = t.TalepFisiSatirlari(kayit);
            var sonraRef = new Dictionary<int, TalepSatirKaydi>();
            foreach (var s in sonra) sonraRef[s.Ref] = s;
            var f = new List<string>();
            Esit(f, "satır sayısı", mevcut.Count + yeniler.Count, sonra.Count);
            foreach (var k in istenen)
            {
                if (k.Ref == null) continue;
                TalepSatirKaydi o;
                if (!sonraRef.TryGetValue(k.Ref.Value, out o)) { f.Add("satır " + k.Ref + " kayboldu"); continue; }
                Esit(f, "satır " + k.Ref + " AMOUNT", k.Miktar, o.Miktar);
            }
            var eklenen = new List<TalepSatirKaydi>();
            foreach (var s in sonra) if (!mevcutRef.ContainsKey(s.Ref)) eklenen.Add(s);
            if (eklenen.Count == yeniKalemler.Count)
                for (var i = 0; i < eklenen.Count; i++)
                {
                    Esit(f, "yeni satır " + (i + 1) + " kod", yeniKalemler[i].Kod, eklenen[i].Kod);
                    Esit(f, "yeni satır " + (i + 1) + " AMOUNT", yeniKalemler[i].Miktar, eklenen[i].Miktar);
                }
            if (yeniHizmet && eklenen.Count == yeniKalemler.Count)
                TalepSatirKartlariniDenetle(f, eklenen.ConvertAll(x => x.Ref), yeniKalemler.ConvertAll(x => x.Tur),
                    yeniKalemler.ConvertAll(x => x.Tur == TalepHizmetSatiri ? oku.Hizmet(x.Kod, HizmetKartTuru(true)).Ref : oku.MalzemeRef(x.Kod)));
            if (f.Count > 0) return DogrulamaTutmadi("Talep güncellemesi", kayit, f);
            var refler = new List<int>();
            foreach (var s in sonra) refler.Add(s.Ref);
            return Cevap.Basari(kayit, "fiche", Kap(kayit, no, refler));
        }

        // Başlık ve satırların STATUS'u (AddRich ikisini birlikte yazar). Karşılanmış satırı olan talep öneriye (0) döndürülmez.
        Cevap TalepDurumYaz(string no, Dictionary<string, object> g)
        {
            if (no.Length > FisNoEnCok) throw new GecersizIstek("Fiş numarası çok uzun.");
            var durum = Json.Tam(g, "status", true).Value;
            if (Array.IndexOf(TalepDurumlari, durum) < 0)
                throw new GecersizIstek("status şunlardan biri olmalı: " + string.Join(", ", Array.ConvertAll(TalepDurumlari, x => x.ToString(CultureInfo.InvariantCulture)))
                    + " (öteki değerler ölçülmedi).");
            var t = TalepOku();
            var l = t.TalepNumarayla(no);
            if (l.Count == 0) return Cevap.Ret("Demand not found");
            if (l.Count > 1) return Cevap.Ret("Bu numarada birden çok talep fişi var; durum yazılmadı.");
            var b = l[0];
            var satirlar = t.TalepFisiSatirlari(b.Ref);
            var degisen = new Dictionary<int, AlanListesi>();
            foreach (var s in satirlar)
            {
                if (durum == 0 && s.Karsilanan > 0) return Cevap.Ret("Karşılanmış satırı olan talep Logo'da öneriye döndürülmez (satır " + s.Ref + ").");
                if (s.Karsilanan > 0) continue;
                if (s.Durum != durum) degisen[s.Ref] = new AlanListesi().Ekle(TalepDurumAlani, durum);
            }
            if (b.Durum == durum && degisen.Count == 0) return Cevap.Basari(b.Ref);
            var baslik = new AlanListesi().Ekle(TalepDurumAlani, durum);
            var h = TalepYaz().TalepGuncelle(b.Ref, baslik, degisen, new List<AlanListesi>());
            if (h != null) return Cevap.Ret(h);
            var f = new List<string>();
            var y = t.TalepKayitla(b.Ref);
            Esit(f, "STATUS", durum, y == null ? (object)"fiş yok" : y.Durum);
            foreach (var s in t.TalepFisiSatirlari(b.Ref))
                if (degisen.ContainsKey(s.Ref)) Esit(f, "satır " + s.Ref + " STATUS", durum, s.Durum);
            return f.Count > 0 ? DogrulamaTutmadi("Talep durumu", b.Ref, f) : Cevap.Basari(b.Ref);
        }

        sealed class TalepKalemi
        {
            public int? Ref;
            public int Tur;
            public string Kod, Birim, Termin;
            public decimal Miktar;
        }

        static TalepKalemi TalepKalemiCoz(Dictionary<string, object> s)
        {
            var k = new TalepKalemi();
            k.Ref = Json.Tam(s, "logicalRef", false);
            if (k.Ref != null && k.Ref.Value <= 0) throw new GecersizIstek("logicalRef geçersiz.");
            k.Tur = TalepSatirTuru(s);
            k.Kod = Kod(s, "itemCode", StokKoduEnCok);
            k.Miktar = Pozitif(s, "amount");
            k.Birim = Json.Metin(s, "unitCode", k.Ref == null);
            k.Termin = Bicim.TarihDenetle(Json.Metin(s, "procureDate", false), "procureDate");
            return k;
        }
    }
}
