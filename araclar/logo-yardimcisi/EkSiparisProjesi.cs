using System;
using System.Collections.Generic;
using System.Text.RegularExpressions;

namespace LogoYardimcisi
{
    // 5126: var olan satış siparişinin yalnız başlık proje kodu; satırlara ve başka alana dokunulmaz.
    // POST /api/SalesOrder/{ref}/project  { number, projectCode, expectedProjectCode }
    // number: kayıt numarası dönem değişince başka siparişe düşebilir; numara tutmazsa yazılmaz.
    // expectedProjectCode CORE'un bu siparişte bildiği koddur (bilmiyorsa null = projesiz). Logo'daki kod ondan farklıysa (elle değişmiş) yazılmaz.
    // Olmayan sipariş 404 değil rettir: CORE 404'ü "yardımcı eski, uç yok" diye okur ve sık dener.
    public sealed partial class Islemler
    {
        static readonly Regex SiparisProjesi = new Regex("^/api/SalesOrder/([0-9]+)/project$");

        partial void SiparisProjesiYollari()
        {
            EkYol((yontem, yol, sorgu, govde) =>
            {
                if (yontem != "POST") return null;
                var m = SiparisProjesi.Match(yol);
                return m.Success ? SiparisProjesiYaz(RefCoz(m), Json.Nesne(govde)) : null;
            });
        }

        Cevap SiparisProjesiYaz(int kayit, Dictionary<string, object> g)
        {
            var no = Kod(g, "number", FisNoEnCok);
            var proje = ProjeKoduOku(g);
            if (proje == null) throw new GecersizIstek("projectCode zorunlu.");
            var beklenen = Json.Metin(g, "expectedProjectCode", false);
            if (beklenen != null && (beklenen.Trim() == "" || beklenen.Length > ProjeKoduEnCok))
                throw new GecersizIstek("expectedProjectCode 1-" + ProjeKoduEnCok + " karakter olmalı.");
            var x = DegisiklikOku().SatisSiparisiRefIle(kayit);
            if (x == null) return Cevap.Ret("Satış siparişi Logo'da bulunamadı (logicalRef " + kayit + "); proje kodu yazılmadı.");
            if (!string.Equals(x.Baslik.No, no, StringComparison.Ordinal))
                return Cevap.Ret("Logo'daki " + kayit + " numaralı kayıt " + no + " siparişi değil; proje kodu yazılmadı.");
            if (x.Baslik.Iptal) return Cevap.Ret("Sipariş Logo'da iptal edilmiş; proje kodu yazılmaz.");
            if (string.Equals(x.Baslik.Proje, proje, StringComparison.Ordinal)) return Cevap.Basari(kayit, "projectCode", x.Baslik.Proje);
            if (!string.Equals(x.Baslik.Proje, beklenen, StringComparison.Ordinal))
                return Cevap.Ret("Logo'da siparişin proje kodu " + (x.Baslik.Proje ?? "boş") + "; CORE " + (beklenen ?? "boş") + " bekliyordu (Logo'da elle değişmiş olabilir). Yazılmadı.");
            foreach (var s in x.Satirlar)
            {
                var kilit = SatisSatiriKilidi(s);
                if (kilit == "sevk edilmiş" || kilit == "faturalanmış")
                    return Cevap.Ret("Logo satırı " + s.Ref + " " + kilit + "; proje kodu CORE'dan yazılmaz, Logo'da elle yazın.");
            }
            if (oku.Proje(proje) == null) return Cevap.Ret(TeklifProjesiYok(proje));
            var h = yaz.Guncelle(Nesne.SatisSiparisi, kayit, new AlanListesi().Ekle("PROJECT_CODE", proje), new Dictionary<int, AlanListesi>(), new List<AlanListesi>());
            if (h != null) return Cevap.Ret(h);
            var y = DegisiklikOku().SatisSiparisiRefIle(kayit);
            var f = new List<string>();
            Esit(f, "PROJECTREF kodu", proje, y == null ? null : y.Baslik.Proje);
            Esit(f, "satır sayısı", x.Satirlar.Count, y == null ? 0 : y.Satirlar.Count);
            return f.Count > 0 ? DogrulamaTutmadi("Satış siparişi proje kodu", kayit, f) : Cevap.Basari(kayit, "projectCode", y.Baslik.Proje);
        }
    }
}
