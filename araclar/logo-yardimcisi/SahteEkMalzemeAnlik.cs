using System.Collections.Generic;
using System.Linq;

namespace LogoYardimcisi
{
    // 4172-7 sahte Logo: kart koduna göre birim satırları ve ambar stokları (ORN- veri). Kart Kartlar'da yoksa null döner.
    public sealed partial class SahteLogo : IMalzemeAnlikOkuma
    {
        public readonly Dictionary<string, List<BirimSatiriKaydi>> SahteBirimler = new Dictionary<string, List<BirimSatiriKaydi>>();
        public readonly Dictionary<string, List<AmbarStokKaydi>> SahteStoklar = new Dictionary<string, List<AmbarStokKaydi>>();

        public List<BirimSatiriKaydi> MalzemeBirimleri(string kod)
        {
            if (MalzemeRef(kod) == 0) return null;
            List<BirimSatiriKaydi> l;
            return SahteBirimler.TryGetValue(kod, out l) ? l.OrderBy(b => b.Sira).ToList() : new List<BirimSatiriKaydi>();
        }

        public List<AmbarStokKaydi> MalzemeStogu(string kod)
        {
            if (MalzemeRef(kod) == 0) return null;
            List<AmbarStokKaydi> l;
            return SahteStoklar.TryGetValue(kod, out l) ? l.Where(s => s.AmbarNo >= 0).OrderBy(s => s.AmbarNo).ToList() : new List<AmbarStokKaydi>();
        }
    }
}
