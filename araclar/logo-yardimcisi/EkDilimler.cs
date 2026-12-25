using System;
using System.Collections.Generic;

namespace LogoYardimcisi
{
    // 4172 iskeleti: yeni uçlar ortak dosyaya dokunmadan dilim dosyalarında yazılır (dilimler paralel, aynı satıra çakışmaz).
    // Sözleşme:
    // - Üretim kodu Ek<Ad>.cs: `partial class Islemler` içinde aşağıdaki partial void yöntemlerden kendisininkini yazar ve EkYol ile yol
    //   ekler. İşleyici kendi yolu değilse null döner; sıra Yonlendir'deki bilinen yollardan sonradır. DELETE hiçbir dilime gelmez (404).
    // - Okuma: dilimin kendi arayüzü (ör. ISatisSiparisiOkuma) Ek<Ad>.cs'te; `partial class SqlOkuma : I...` ve `partial class SahteLogo : I...`
    //   uygular. SQL metni `partial class Sorgular` içinde FirmaTablosu/DonemTablosu ile kurulur, yalnız SELECT ve parametreli.
    //   Ölçülmemiş sütunlar EkDogrulanmadi ile Sorgular.TumDogrulanmadi listesine girer.
    // - Yazma: `partial class ComLogo` ve `partial class SahteLogo` içinde, dilimin kendi yazıcı arayüzüyle; yazmadan sonra SQL ile geri okuma.
    // - Sahte Logo ek alanları SahteEk<Ad>.cs, testler TestlerEk<Ad>.cs (`partial class Testler`, T_ ile başlayan yöntemler).
    public sealed partial class Islemler
    {
        readonly List<Func<string, string, Dictionary<string, string>, string, Cevap>> ekYollar = new List<Func<string, string, Dictionary<string, string>, string, Cevap>>();

        // Testler de bununla geçici yol ekler (DELETE'in dilime ulaşmadığını sınamak için).
        internal void EkYol(Func<string, string, Dictionary<string, string>, string, Cevap> isleyici)
        {
            ekYollar.Add(isleyici);
        }

        void EkYollariKur()
        {
            SatisSiparisiYollari();
            SozlukYollari();
            SatisDegisiklikYollari();
            TalepYollari();
            SatinAlmaSiparisiYollari();
            BelgeIcerigiYollari();
            MalzemeAnlikYollari();
            DegisenYollariKur();
            HizmetAramaYollari();
            TeklifProjesiYollari();
            TalepHizmetYollari();
            SiparisProjesiYollari();
        }

        // 4172-1 satış siparişi okuma (yazar A)
        partial void SatisSiparisiYollari();
        // 4172-2 seçim listeleri ve kurlar (yazar B)
        partial void SozlukYollari();
        // 4172-4 satış teklifi ve siparişi değişiklik ve durum (yazar A)
        partial void SatisDegisiklikYollari();
        // 4172-3 talep fişi bulma, güncelleme, durum (yazar C)
        partial void TalepYollari();
        // 4172-5 satın alma siparişi liste, geçmiş, durum (yazar C)
        partial void SatinAlmaSiparisiYollari();
        // 4172-6 belge içeriği (yazar C)
        partial void BelgeIcerigiYollari();
        // 4172-7 tek malzeme birim ve stok (yazar B)
        partial void MalzemeAnlikYollari();
        // 4419 S5 değişen belgeler ve satış teklifi listesi
        partial void DegisenYollariKur();
        // 4540 (3) hizmet kartı araması
        partial void HizmetAramaYollari();
        // 4636 C satış teklifinin proje kodu
        partial void TeklifProjesiYollari();
        // 4667 talep fişinde hizmet satırı denetimi
        partial void TalepHizmetYollari();
        // 5126 satış siparişinin proje kodu
        partial void SiparisProjesiYollari();
    }

    public sealed partial class Sorgular
    {
        // Dogrulanmadi ile dilimlerin eklediği ölçülmemiş sütunlar.
        public static List<string> TumDogrulanmadi()
        {
            var l = new List<string>(Dogrulanmadi);
            EkDogrulanmadi(l);
            return l;
        }

        static partial void EkDogrulanmadi(List<string> liste);
    }
}
