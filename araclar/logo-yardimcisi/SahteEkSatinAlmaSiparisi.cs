using System;
using System.Collections.Generic;
using System.Linq;

namespace LogoYardimcisi
{
    // YALNIZ TEST: 4172-5 satın alma siparişi listesi ve malzeme geçmişi (yalnız TRCODE 2; satış siparişi gelmez).
    public sealed partial class SahteLogo : ISatinAlmaSiparisiOkuma
    {
        // Satır kaydı -> sevk edilen miktar (SHIPPEDAMOUNT).
        public Dictionary<int, decimal> SevkMiktarlari = new Dictionary<int, decimal>();

        IEnumerable<Fis> SatinAlmaFisleri() { return Fisler.Where(x => x.Nesne == Nesne.SatinAlmaSiparisi && x.Trcode == 2); }

        public List<SatinAlmaBasligi> SatinAlmaBasliklari(string cariKod, int sonGorulen, DateTime baslangic, int enCok)
        {
            return SatinAlmaFisleri().Where(x => x.Ref > sonGorulen && x.Tarih >= baslangic && (cariKod == null || x.Cari == cariKod)).OrderBy(x => x.Ref).Take(enCok)
                .Select(f =>
                {
                    var b = new SatinAlmaBasligi();
                    b.Ref = f.Ref;
                    b.No = f.No;
                    b.Tarih = f.Tarih;
                    b.CariKod = f.Cari;
                    b.Durum = f.Durum;
                    b.Iptal = f.Iptal;
                    b.DovizTuru = f.DovizTuru;
                    b.Brut = f.Net;
                    b.Net = f.Net;
                    return b;
                }).ToList();
        }

        public List<SatinAlmaGecmisSatiri> SatinAlmaGecmisi(string malzemeKod, DateTime baslangic, int enCok)
        {
            return SatinAlmaFisleri().Where(f => f.Tarih >= baslangic).SelectMany(f => f.Satirlar.Where(s => s.Tur == 0 && s.Kod == malzemeKod))
                .OrderByDescending(s => s.Ust.Tarih).ThenByDescending(s => s.Ref).Take(enCok).Select(s =>
                {
                    var x = new SatinAlmaGecmisSatiri();
                    x.SiparisRef = s.Ust.Ref;
                    x.SiparisNo = s.Ust.No;
                    x.Tarih = s.Ust.Tarih;
                    x.CariKod = s.Ust.Cari;
                    x.Durum = s.Ust.Durum;
                    x.Iptal = s.Ust.Iptal;
                    x.SatirRef = s.Ref;
                    x.Miktar = s.Miktar;
                    decimal sevk;
                    x.Sevk = SevkMiktarlari.TryGetValue(s.Ref, out sevk) ? sevk : 0m;
                    x.Birim = s.Birim;
                    x.Fiyat = s.Fiyat;
                    x.DovizTuru = s.Ust.DovizTuru;
                    x.Kapali = s.Kapali;
                    return x;
                }).ToList();
        }
    }
}
