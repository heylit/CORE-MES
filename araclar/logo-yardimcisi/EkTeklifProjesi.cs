using System;
using System.Collections.Generic;
using System.Text.RegularExpressions;

namespace LogoYardimcisi
{
    // 4636 C: var olan satış teklifinin yalnız proje kodu.
    // POST /api/SalesOffer/{ref}/project  { projectCode, expectedProjectCode }
    // expectedProjectCode CORE'un bu teklifte bildiği koddur (bilmiyorsa null = projesiz). Logo'daki kod ondan farklıysa (elle değişmiş) yazılmaz.
    // Alan adı (teklif_proje_alani) ölçülmeden uç kapalıdır (501). Yazdıktan sonra SQL ile geri okunur; cevapta okunan kod.
    public sealed partial class Islemler
    {
        static readonly Regex TeklifProjesi = new Regex("^/api/SalesOffer/([0-9]+)/project$");
        public const string TeklifProjeKapali = "Satış teklifinin proje alanı Logo'da ölçülmedi; ayar dosyasına teklif_proje_alani yazılınca açılır (kurulum/logo-yardimcisi.md).";

        static string TeklifProjesiYok(string kod)
        {
            return "Proje " + kod + " Logo'da yok; önce proje kartı açılmalı.";
        }

        partial void TeklifProjesiYollari()
        {
            EkYol((yontem, yol, sorgu, govde) =>
            {
                if (yontem != "POST") return null;
                var m = TeklifProjesi.Match(yol);
                return m.Success ? TeklifProjesiYaz(RefCoz(m), Json.Nesne(govde)) : null;
            });
        }

        Cevap TeklifProjesiYaz(int kayit, Dictionary<string, object> g)
        {
            if (ayar.TeklifProjeAlani == null) return Cevap.Hata(501, TeklifProjeKapali);
            var proje = ProjeKoduOku(g);
            if (proje == null) throw new GecersizIstek("projectCode zorunlu.");
            var beklenen = Json.Metin(g, "expectedProjectCode", false);
            if (beklenen != null && (beklenen.Trim() == "" || beklenen.Length > ProjeKoduEnCok))
                throw new GecersizIstek("expectedProjectCode 1-" + ProjeKoduEnCok + " karakter olmalı.");
            var t = oku.TeklifRefIle(kayit);
            if (t == null) return Cevap.Hata(404, "Offer not found");
            if (t.Iptal) return Cevap.Ret("Teklif Logo'da iptal edilmiş; proje kodu yazılmaz.");
            if (string.Equals(t.Proje, proje, StringComparison.Ordinal)) return Cevap.Basari(kayit, "projectCode", t.Proje);
            if (!string.Equals(t.Proje, beklenen, StringComparison.Ordinal))
                return Cevap.Ret("Logo'da teklifin proje kodu " + (t.Proje ?? "boş") + "; CORE " + (beklenen ?? "boş") + " bekliyordu (Logo'da elle değişmiş olabilir). Yazılmadı.");
            if (oku.Proje(proje) == null) return Cevap.Ret(TeklifProjesiYok(proje));
            var h = yaz.Guncelle(Nesne.SatisTeklifi, kayit, new AlanListesi().Ekle(ayar.TeklifProjeAlani, proje), new Dictionary<int, AlanListesi>(), new List<AlanListesi>());
            if (h != null) return Cevap.Ret(h);
            var s = oku.TeklifRefIle(kayit);
            var f = new List<string>();
            Esit(f, "PROJECTREF kodu", proje, s == null ? null : s.Proje);
            return f.Count > 0 ? DogrulamaTutmadi("Teklif proje kodu", kayit, f) : Cevap.Basari(kayit, "projectCode", s.Proje);
        }
    }
}
