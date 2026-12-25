using System.Collections.Generic;
using System.Linq;

namespace LogoYardimcisi
{
    // 4172-4: kayıt numarasıyla satış siparişi, sahte Logo'nun fişlerinden türetilir; böylece Guncelle sonrası geri okuma yazılanı görür.
    // Sevk bağları (irsaliye, fatura) Logo Objects ile yazılmadığından testler SatisSevkleri'ne doğrudan koyar.
    public sealed partial class SahteLogo : ISatisDegisiklikOkuma
    {
        public readonly Dictionary<int, List<SatisSevkBagi>> SatisSevkleri = new Dictionary<int, List<SatisSevkBagi>>();

        // Doluyken Post başarılı görünür ama SQL'de iptal görünmez (geri okuma tutmazlığı benzetimi).
        public bool IptalGeriOkunmaz;
        // Aynı benzetim başlık proje kodu için (5126).
        public bool ProjeGeriOkunmaz;

        public SatisSiparisiIcerigi SatisSiparisiRefIle(int kayit)
        {
            var f = Fisler.FirstOrDefault(x => x.Nesne == Nesne.SatisSiparisi && x.Ref == kayit);
            if (f == null) return null;
            var c = new SatisSiparisiIcerigi();
            c.Baslik.Ref = f.Ref;
            c.Baslik.No = f.No;
            c.Baslik.CariKodu = f.Cari;
            c.Baslik.Tarih = f.Tarih;
            c.Baslik.Durum = f.Durum;
            c.Baslik.Iptal = f.Iptal && !IptalGeriOkunmaz;
            c.Baslik.DovizTuru = f.DovizTuru;
            c.Baslik.Kur = f.Kur;
            c.Baslik.Proje = ProjeGeriOkunmaz ? null : f.Proje;
            var sira = 0;
            foreach (var s in f.Satirlar)
            {
                var x = new SatisSiparisiSatiri();
                x.Ref = s.Ref;
                x.SiraNo = ++sira;
                x.SatirTuru = s.Tur;
                x.Kod = s.Kod;
                x.Birim = s.Birim;
                x.Miktar = s.Miktar;
                x.Fiyat = s.Fiyat;
                x.Kdv = s.Kdv;
                x.Kapali = s.Kapali;
                x.Iptal = s.Iptal;
                x.Termin = s.Termin;
                List<SatisSevkBagi> b;
                if (SatisSevkleri.TryGetValue(s.Ref, out b))
                    foreach (var y in b)
                    {
                        x.Sevkler.Add(y);
                        x.Sevk += y.Miktar;
                    }
                c.Satirlar.Add(x);
            }
            return c;
        }
    }
}
