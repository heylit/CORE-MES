using System;
using System.Collections.Generic;

namespace LogoYardimcisi
{
    // 4172-1: sahte Logo'daki satış siparişleri. Testler doğrudan doldurur; süzme SqlOkuma'daki SQL ile aynı kuralla.
    public sealed partial class SahteLogo : ISatisSiparisiOkuma
    {
        public readonly List<SatisSiparisiIcerigi> SatisSiparisleriVeri = new List<SatisSiparisiIcerigi>();

        public List<SatisSiparisiBasligi> SatisSiparisleri(int sonGorulen, DateTime baslangic, string cariKodu, int enCok)
        {
            var l = new List<SatisSiparisiBasligi>();
            foreach (var x in SatisSiparisleriVeri)
            {
                var b = x.Baslik;
                if (b.Ref <= sonGorulen || b.Tarih < baslangic || (cariKodu != null && b.CariKodu != cariKodu)) continue;
                l.Add(b);
            }
            l.Sort((a, c) => a.Ref.CompareTo(c.Ref));
            return l.Count > enCok ? l.GetRange(0, enCok) : l;
        }

        public SatisSiparisiIcerigi SatisSiparisi(string no)
        {
            var bulunan = SatisSiparisleriVeri.FindAll(x => x.Baslik.No == no);
            if (bulunan.Count > 1) throw new BirdenCokKayit(no);
            return bulunan.Count == 0 ? null : bulunan[0];
        }

        public List<AcikSatisSatiri> MalzemeninAcikSatislari(string malzemeKodu, int enCok)
        {
            var l = new List<AcikSatisSatiri>();
            foreach (var x in SatisSiparisleriVeri)
            {
                if (x.Baslik.Iptal) continue;
                foreach (var s in x.Satirlar)
                {
                    if (s.SatirTuru != 0 || s.Kod != malzemeKodu || s.Kapali || s.Iptal) continue;
                    var a = new AcikSatisSatiri();
                    a.SiparisRef = x.Baslik.Ref;
                    a.SiparisNo = x.Baslik.No;
                    a.Tarih = x.Baslik.Tarih;
                    a.CariKodu = x.Baslik.CariKodu;
                    a.SatirRef = s.Ref;
                    a.Miktar = s.Miktar;
                    a.Sevk = s.Sevk;
                    a.Termin = s.Termin;
                    l.Add(a);
                }
            }
            return l.Count > enCok ? l.GetRange(0, enCok) : l;
        }
    }
}
