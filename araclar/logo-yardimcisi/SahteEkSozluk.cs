using System;
using System.Collections.Generic;
using System.Linq;

namespace LogoYardimcisi
{
    // 4172-2 sahte Logo: testlerin doldurduğu seçim listeleri (ORN- veri).
    public sealed partial class SahteLogo : ISozlukOkuma
    {
        public readonly List<OdemePlaniKaydi> SahteOdemePlanlari = new List<OdemePlaniKaydi>();
        public readonly List<MasrafMerkeziKaydi> SahteMasrafMerkezleri = new List<MasrafMerkeziKaydi>();
        public readonly List<DovizKaydi> SahteDovizler = new List<DovizKaydi>();
        // Günlük kur geçmişi; Kurlar(tarih) her tür için tarihe kadarki son satırı seçer (SQL ile aynı kural).
        public readonly List<KurKaydi> SahteKurlar = new List<KurKaydi>();
        public readonly List<ProjeListeKaydi> SahteProjeler = new List<ProjeListeKaydi>();
        public DateTime? SonKurTarihi;

        public List<OdemePlaniKaydi> OdemePlanlari() { return SahteOdemePlanlari.OrderBy(x => x.Ref).ToList(); }
        public List<MasrafMerkeziKaydi> MasrafMerkezleri() { return SahteMasrafMerkezleri.OrderBy(x => x.Ref).ToList(); }
        public List<DovizKaydi> Dovizler() { return SahteDovizler.OrderBy(x => x.Tur).ThenBy(x => x.Firma).ToList(); }

        public List<KurKaydi> Kurlar(DateTime tarih)
        {
            SonKurTarihi = tarih;
            return SahteKurlar.Where(k => k.Tarih.Date <= tarih.Date).GroupBy(k => k.DovizTuru)
                .Select(g => g.OrderByDescending(k => k.Tarih).First()).OrderBy(k => k.DovizTuru).ToList();
        }

        public List<ProjeListeKaydi> ProjeListesi(int sonGorulen, string metin, int enCok)
        {
            return SahteProjeler.Where(p => p.Ref > sonGorulen && (string.IsNullOrEmpty(metin) || (p.Kod ?? "").Contains(metin) || (p.Ad ?? "").Contains(metin)))
                .OrderBy(p => p.Ref).Take(enCok).ToList();
        }
    }
}
