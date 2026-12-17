using System;
using System.Collections.Generic;
using System.Linq;

namespace LogoYardimcisi
{
    // 4540 (3): talepte hizmet kalemi aranırken Logo'daki alınan hizmet kartları da aranır (malzeme aramasının hizmet karşılığı). Yalnız okur;
    // kullanım dışı kart gelmez. Kart CORE'a taslak hizmet kartı olarak alınır; CORE kartı Logo'ya gidince aynı kodlu kart "var mı" ile bulunur.
    public interface IHizmetAramaOkuma
    {
        List<HizmetKaydi> HizmetAra(string metin, int kartTuru, int enCok);
    }

    public sealed partial class Sorgular
    {
        public string HizmetAraSorgusu
        {
            get
            {
                return "SELECT TOP (@enCok) LOGICALREF, CODE, DEFINITION_, ACTIVE FROM " + FirmaTablosu("SRVCARD")
                    + " WHERE CARDTYPE = @tur AND ACTIVE = 0 AND (CODE LIKE @desen ESCAPE '\\' OR DEFINITION_ LIKE @desen ESCAPE '\\') ORDER BY CODE";
            }
        }
    }

    public sealed partial class SqlOkuma : IHizmetAramaOkuma
    {
        public List<HizmetKaydi> HizmetAra(string metin, int kartTuru, int enCok)
        {
            var l = new List<HizmetKaydi>();
            foreach (var s in Sorgula(q.HizmetAraSorgusu, P("@desen", Desen(metin)), P("@tur", kartTuru), P("@enCok", enCok)))
            {
                var k = new HizmetKaydi();
                k.Ref = Tam(s[0]);
                k.Kod = Metin(s[1]);
                k.Ad = Metin(s[2]);
                k.Pasif = Bayrak(s[3]);
                l.Add(k);
            }
            return l;
        }
    }

    public sealed partial class Islemler
    {
        partial void HizmetAramaYollari()
        {
            EkYol((yontem, yol, sorgu, govde) =>
            {
                if (yontem != "GET" || (yol != "/api/PurchaseService/search" && yol != "/api/SalesService/search")) return null;
                var o = oku as IHizmetAramaOkuma;
                if (o == null) return Cevap.Hata(404, "Not found");
                string q;
                if (!sorgu.TryGetValue("q", out q) || q == null || q.Trim().Length < CariAramaEnAz)
                    throw new GecersizIstek("q en az " + CariAramaEnAz + " karakter olmalı.");
                q = q.Trim();
                if (q.Length > 100) throw new GecersizIstek("q en çok 100 karakter olabilir.");
                var l = new List<object>();
                foreach (var k in o.HizmetAra(q, HizmetKartTuru(yol == "/api/PurchaseService/search"), CariAramaEnCok))
                {
                    var g = new Dictionary<string, object>();
                    g["logicalRef"] = k.Ref;
                    g["code"] = k.Kod;
                    g["name"] = k.Ad;
                    l.Add(g);
                }
                return new Cevap(200, l);
            });
        }
    }
}
