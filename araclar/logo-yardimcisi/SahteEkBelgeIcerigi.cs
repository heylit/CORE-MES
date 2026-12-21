using System.Collections.Generic;
using System.Linq;

namespace LogoYardimcisi
{
    // YALNIZ TEST: 4172-6 belge içeriği. Talep fişleri sahte Logo'daki fişlerden, irsaliye ve fatura testte konan içeriklerden okunur.
    public sealed partial class SahteLogo : IBelgeIcerigiOkuma
    {
        public List<BelgeIcerigi> Icerikler = new List<BelgeIcerigi>();
        // 4540 (1): talep fişini açan Logo kullanıcısı (fiş kaydı -> ad).
        public Dictionary<int, string> TalepAcanlar = new Dictionary<int, string>();

        public BelgeIcerigi BelgeIcerigiOku(string tur, int kayit)
        {
            if (tur != "talep") return Icerikler.FirstOrDefault(x => x.Tur == tur && x.Ref == kayit);
            var f = Fisler.FirstOrDefault(x => x.Nesne == Nesne.TalepFisi && x.Ref == kayit);
            if (f == null) return null;
            var b = new BelgeIcerigi();
            b.Tur = tur;
            b.Ref = f.Ref;
            b.No = f.No;
            b.Tarih = f.Tarih;
            b.Durum = f.Durum;
            string p;
            b.ProjeKod = TalepProjeleri.TryGetValue(f.Ref, out p) ? p : null;
            b.Olusturan = TalepAcanlar.TryGetValue(f.Ref, out p) ? p : null;
            b.TurOkundu = !TalepTuruSutunuYok;
            foreach (var s in f.Satirlar.OrderBy(x => x.Ref))
            {
                var x = new BelgeIcerikSatiri();
                x.Ref = s.Ref;
                x.SatirTuru = TalepTuruSutunuYok ? (int?)null : s.Tur;
                x.Kod = s.Kod;
                x.Miktar = s.Miktar;
                x.Karsilanan = s.Karsilanan;
                x.Durum = s.Durum;
                x.Aciklama = s.Aciklama;
                b.Satirlar.Add(x);
            }
            return b;
        }
    }
}
