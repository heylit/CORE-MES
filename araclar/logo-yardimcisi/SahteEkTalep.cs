using System;
using System.Collections.Generic;
using System.Linq;

namespace LogoYardimcisi
{
    // YALNIZ TEST: 4172-3 talep fişi okuması ve doDemand güncellemesi. Alan adları EkTalep.cs'teki varsayımdır (DOĞRULANMADI);
    // listede olmayan alan gerçek Logo gibi "[code=14]" verir. Karşılanmış satıra miktar yazılırsa Logo gibi reddeder.
    public sealed partial class SahteLogo : ITalepOkuma, ITalepYazici, ITalepHizmetOkuma
    {
        static readonly HashSet<string> TalepBaslikAlanlari = K(Islemler.TalepTarihAlani, Islemler.TalepDurumAlani);
        static readonly HashSet<string> TalepSatirAlanlari = K("ITEM_CODE", Islemler.TalepMiktarAlani, "UNIT_CODE", "UNIT_CONV1", "UNIT_CONV2", "MEET_TYPE", "LINE_TYPE",
            Islemler.TalepDurumAlani, "USER_NAME", Islemler.TalepTerminAlani);
        public Dictionary<int, string> TalepProjeleri = new Dictionary<int, string>();
        public int TalepGuncellemeSayisi;
        // Post true ama kayıt değişmedi: geri okumanın yakaladığını sınar.
        public bool TalepYazilmasin;
        // 4667: Logo LINE_TYPE'ı yok sayar, satırı malzeme sanar (ITEMREF malzeme kartı ya da 0): yazma sonrası denetimin yakaladığını sınar.
        public bool TalepTuruYokSayilir;
        // 4667: DEMANDLINE'da LINETYPE sütunu yok (SQL 207): tür okunmaz.
        public bool TalepTuruSutunuYok;
        // 4667: Logo'da görülen başka satır türleri (denetim iletisi için).
        public List<int> TalepSatirTurleriEk = new List<int>();

        void TalepSatirTuruYaz(Satir x, int tur)
        {
            x.Tur = TalepTuruYokSayilir ? 0 : tur;
            if (x.Tur == Islemler.TalepHizmetSatiri)
            {
                var h = Hizmetler.FirstOrDefault(y => y.Item1.Kod == x.Kod && y.Item2 == 1);
                x.KartRef = h == null ? 0 : h.Item1.Ref;
            }
            else x.KartRef = MalzemeRef(x.Kod);
        }

        IEnumerable<Satir> TalepSatirlariHepsi() { return TalepFisleri().SelectMany(x => x.Satirlar); }

        public TalepHizmetDenetimi TalepHizmetSatiriAra()
        {
            var d = new TalepHizmetDenetimi();
            if (TalepTuruSutunuYok) return d;
            d.Turler = TalepSatirlariHepsi().Select(x => x.Tur).Concat(TalepSatirTurleriEk).Distinct().OrderBy(x => x).Take(20).ToList();
            d.Bulundu = TalepSatirlariHepsi().Any(x => x.Tur == Islemler.TalepHizmetSatiri && Hizmetler.Any(y => y.Item1.Ref == x.KartRef));
            return d;
        }

        public List<TalepSatirKarti> TalepSatirKartlari(List<int> satirRefleri)
        {
            var l = new List<TalepSatirKarti>();
            foreach (var r in satirRefleri)
            {
                var s = TalepSatirlariHepsi().FirstOrDefault(x => x.Ref == r);
                if (s == null) continue;
                var k = new TalepSatirKarti();
                k.Ref = s.Ref;
                k.Tur = TalepTuruSutunuYok ? (int?)null : s.Tur;
                k.KartRef = s.KartRef;
                l.Add(k);
            }
            return l;
        }

        IEnumerable<Fis> TalepFisleri() { return Fisler.Where(x => x.Nesne == Nesne.TalepFisi); }

        TalepBasligiKaydi TalepBasligiYap(Fis f)
        {
            var b = new TalepBasligiKaydi();
            b.Ref = f.Ref;
            b.No = f.No;
            b.Tarih = f.Tarih;
            b.Durum = f.Durum;
            string p;
            b.ProjeKod = TalepProjeleri.TryGetValue(f.Ref, out p) ? p : null;
            b.SatirSayisi = f.Satirlar.Count;
            b.ToplamMiktar = f.Satirlar.Sum(x => x.Miktar);
            return b;
        }

        public List<TalepBasligiKaydi> TalepNumarayla(string no)
        {
            return TalepFisleri().Where(x => x.No == no).OrderBy(x => x.Ref).Take(2).Select(TalepBasligiYap).ToList();
        }

        public TalepBasligiKaydi TalepKayitla(int kayit)
        {
            var f = TalepFisleri().FirstOrDefault(x => x.Ref == kayit);
            return f == null ? null : TalepBasligiYap(f);
        }

        public List<TalepSatirKaydi> TalepFisiSatirlari(int fisRef)
        {
            var f = TalepFisleri().FirstOrDefault(x => x.Ref == fisRef);
            if (f == null) return new List<TalepSatirKaydi>();
            return f.Satirlar.OrderBy(x => x.Ref).Select(s =>
            {
                var x = new TalepSatirKaydi();
                x.Ref = s.Ref;
                x.Kod = s.Kod;
                x.Miktar = s.Miktar;
                x.Karsilanan = s.Karsilanan;
                x.Durum = s.Durum;
                x.Tur = TalepTuruSutunuYok ? (int?)null : s.Tur;
                return x;
            }).ToList();
        }

        public List<TalepBasligiKaydi> TalepBasliklari(int sonGorulen, DateTime baslangic, int enCok)
        {
            return TalepFisleri().Where(x => x.Ref > sonGorulen && (x.Tarih == null || x.Tarih.Value >= baslangic)).OrderBy(x => x.Ref).Take(enCok)
                .Select(TalepBasligiYap).ToList();
        }

        public LogoHatasi TalepGuncelle(int kayit, AlanListesi baslik, Dictionary<int, AlanListesi> satirlar, List<AlanListesi> yeniSatirlar)
        {
            Giris();
            TalepGuncellemeSayisi++;
            SonGuncellenenSatirlar = satirlar;
            SonYeniSatirlar = yeniSatirlar;
            var h = AlanDenetle(TalepBaslikAlanlari, baslik);
            if (h != null) return h;
            foreach (var a in satirlar.Values.Concat(yeniSatirlar))
            {
                h = AlanDenetle(TalepSatirAlanlari, a);
                if (h != null) return h;
            }
            var f = TalepFisleri().FirstOrDefault(x => x.Ref == kayit);
            if (f == null) return new LogoHatasi(-1, "Read false");
            if (f.Satirlar.Count(x => satirlar.ContainsKey(x.Ref)) != satirlar.Count) return new LogoHatasi(-1, "eşlenemedi");
            foreach (var x in f.Satirlar)
            {
                AlanListesi a;
                if (satirlar.TryGetValue(x.Ref, out a) && a.Var(Islemler.TalepMiktarAlani) && x.Karsilanan > 0) return new LogoHatasi(0, "Karşılanmış satır değiştirilemez");
            }
            if (TalepYazilmasin) return null;
            if (baslik.Var(Islemler.TalepDurumAlani)) f.Durum = I(baslik.Deger(Islemler.TalepDurumAlani));
            if (baslik.Var(Islemler.TalepTarihAlani)) f.Tarih = LogoTarihi(baslik.Deger(Islemler.TalepTarihAlani));
            foreach (var x in f.Satirlar)
            {
                AlanListesi a;
                if (!satirlar.TryGetValue(x.Ref, out a)) continue;
                if (a.Var(Islemler.TalepMiktarAlani)) x.Miktar = D(a.Deger(Islemler.TalepMiktarAlani));
                if (a.Var(Islemler.TalepDurumAlani)) x.Durum = I(a.Deger(Islemler.TalepDurumAlani));
                if (a.Var(Islemler.TalepTerminAlani)) x.Termin = LogoTarihi(a.Deger(Islemler.TalepTerminAlani));
            }
            foreach (var a in yeniSatirlar)
            {
                var x = new Satir();
                x.Ref = YeniRef();
                x.Kod = (string)a.Deger("ITEM_CODE");
                TalepSatirTuruYaz(x, a.Var("LINE_TYPE") ? I(a.Deger("LINE_TYPE")) : 0);
                x.Miktar = D(a.Deger(Islemler.TalepMiktarAlani));
                x.Durum = I(a.Deger(Islemler.TalepDurumAlani));
                x.Ust = f;
                f.Satirlar.Add(x);
            }
            return null;
        }
    }
}
