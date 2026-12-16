using System;
using System.Collections.Generic;
using System.Linq;

namespace LogoYardimcisi
{
    // YALNIZ TEST: 4540 (3) hizmet kartı araması, sahte Logo'daki hizmet kartlarından (kod ya da ad içerir, büyük küçük harf duyarsız).
    public sealed partial class SahteLogo : IHizmetAramaOkuma
    {
        public List<HizmetKaydi> HizmetAra(string metin, int kartTuru, int enCok)
        {
            return Hizmetler
                .Where(x => x.Item2 == kartTuru && !x.Item1.Pasif
                    && ((x.Item1.Kod ?? "").IndexOf(metin, StringComparison.OrdinalIgnoreCase) >= 0 || (x.Item1.Ad ?? "").IndexOf(metin, StringComparison.OrdinalIgnoreCase) >= 0))
                .Select(x => x.Item1).OrderBy(x => x.Kod, StringComparer.Ordinal).Take(enCok).ToList();
        }
    }
}
