using System;
using System.Collections.Generic;
using System.Linq;

namespace LogoYardimcisi
{
    // YALNIZ TEST: 4419 S5 değişen belge başlıkları ve satış teklifi listesi; testler türe göre doğrudan doldurur.
    public sealed partial class SahteLogo : IDegisenOkuma
    {
        public Dictionary<string, List<DegisenBelgeBasligi>> BelgeBasliklari = new Dictionary<string, List<DegisenBelgeBasligi>>();
        public List<string> DegisenTurIstekleri = new List<string>();

        List<DegisenBelgeBasligi> TurBasliklari(string tur)
        {
            if (Array.IndexOf(Sorgular.DegisenTurleri, tur) < 0) throw new ArgumentException("Bilinmeyen tür: " + tur);
            List<DegisenBelgeBasligi> l;
            return BelgeBasliklari.TryGetValue(tur, out l) ? l : new List<DegisenBelgeBasligi>();
        }

        public List<DegisenBelgeBasligi> DegisenBelgeler(string tur, DateTime sonra, int sonRef, DateTime baslangic, int enCok)
        {
            DegisenTurIstekleri.Add(tur);
            return TurBasliklari(tur).Where(x => x.Tarih >= baslangic && x.Degisme.HasValue && (x.Degisme.Value > sonra || (x.Degisme.Value == sonra && x.Ref > sonRef)))
                .OrderBy(x => x.Degisme.Value).ThenBy(x => x.Ref).Take(enCok).ToList();
        }

        public List<DegisenBelgeBasligi> SatisTeklifleri(int sonGorulen, DateTime baslangic, int enCok)
        {
            return TurBasliklari("satis-teklifi").Where(x => x.Ref > sonGorulen && x.Tarih >= baslangic).OrderBy(x => x.Ref).Take(enCok).ToList();
        }
    }
}
