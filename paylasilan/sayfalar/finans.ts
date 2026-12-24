import type { IkinciMenuTanimi, SayfaTanimi } from '../sayfa-tanimi.ts';

// Finans tek sayfadır; kendi sayfaları ikinci menüdedir. Her madde finans ekranını kendi adresinde açar, ekran maddeleri kendi
// sekmesi olarak çizer (1392 a).
// Sira 5: Sistem Ayarları (10) Yönetim grubunda en sonda kalır.
export const FINANS_SAYFALARI = [
  { yol: '/finans', islem: 'sayfa.finans', baslik: 'Finans ve Muhasebe', simge: 'lira', grup: 'Yönetim', sira: 5 },
] as const satisfies readonly SayfaTanimi[];

// Firmalar firma kartı yetkisiyle (musteri-tedarikci.oku), genel gider oranı ve birim maliyetler maliyet yetkisiyle (finans.maliyet-oku), öteki maddeler finans rakamlarıyla (finans.oku) açılır: yalnız firma
// yetkisi olan kullanıcı finansa girince yalnız Firmalar'ı görür. Kartın asıl sayfası Müşteriler ve Tedarikçiler'dir (kart #1164).
export const FINANS_IKINCI_MENU = {
  kok: '/finans',
  baslik: 'Finans ve Muhasebe',
  simge: 'lira',
  // Ekran dolgusunu ve kaydırmasını kendisi yapar; kabuk içerik alanını dolgusuz verir, tam ekran düğmesi kalır.
  cerceveli: true,
  sayacUcu: '/finans/menu-sayaclari',
  gruplar: [
    { baslik: 'Kayıt', maddeler: [
      { anahtar: 'ana-sayfa', baslik: 'Pano', yol: '/finans', simge: 'gauge', islem: 'finans.oku' },
      { anahtar: 'kayitlar', baslik: 'Kayıtlar', yol: '/finans/kayitlar', simge: 'list', islem: 'finans.oku' },
      { anahtar: 'firmalar', baslik: 'Firmalar', yol: '/finans/firmalar', simge: 'user', islem: 'musteri-tedarikci.oku' },
      { anahtar: 'cekler', baslik: 'Çek ve senet', yol: '/finans/cekler', simge: 'layers', islem: 'finans.oku' },
      // 3971: ikinci kişi onayı; karar finans.onay, talep ve uygulama talep edenin.
      { anahtar: 'onaylar', baslik: 'Onaylar', yol: '/finans/onaylar', simge: 'clipboard-check', islem: 'finans.oku' },
    ] },
    { baslik: 'Nakit', maddeler: [
      { anahtar: 'nakit', baslik: 'Nakit planı', yol: '/finans/nakit', simge: 'chart', islem: 'finans.oku' },
      { anahtar: 'butce', baslik: 'Bütçe', yol: '/finans/butce', simge: 'target', islem: 'finans.oku' },
      { anahtar: 'vergi', baslik: 'Vergi takvimi', yol: '/finans/vergi', simge: 'clock', islem: 'finans.oku' },
    ] },
    { baslik: 'Rapor', maddeler: [
      { anahtar: 'durum', baslik: 'Durum ve öneriler', yol: '/finans/durum', simge: 'eye', islem: 'finans.oku' },
      { anahtar: 'gelir-tablosu', baslik: 'Gelir tablosu', yol: '/finans/gelir-tablosu', simge: 'grid', islem: 'finans.oku' },
      { anahtar: 'karar-araclari', baslik: 'Karar araçları', yol: '/finans/karar-araclari', simge: 'tool', islem: 'finans.oku' },
      { anahtar: 'ay-sonu', baslik: 'Ay sonu kapanışı', yol: '/finans/ay-sonu', simge: 'check', islem: 'finans.oku' },
      { anahtar: 'tahminler', baslik: 'Tahminler ve doğruluk', yol: '/finans/tahminler', simge: 'lab', islem: 'finans.oku' },
      // 3675 D3: Logo faturaları ile finans faturalarının karşılaştırması; yalnız okuma, Logo okuması açıksa dolar.
      { anahtar: 'logo-uyum', baslik: 'Logo uyumu', yol: '/finans/logo-uyum', simge: 'sort', islem: 'finans.oku' },
    ] },
    { baslik: 'Maliyet ve ayar', maddeler: [
      { anahtar: 'genel-gider', baslik: 'Genel gider oranı', yol: '/finans/genel-gider', simge: 'tag', islem: 'finans.maliyet-oku' },
      { anahtar: 'saatlik-maliyet', baslik: 'Saatlik maliyetler', yol: '/finans/saatlik-maliyet', simge: 'lira', islem: 'finans.maliyet-oku' },
      // 4106 a: satın alınan malzemenin birim maliyeti (Reçete ve Rota > Malzemeler'den taşındı).
      { anahtar: 'malzeme-maliyet', baslik: 'Malzeme maliyetleri', yol: '/finans/malzeme-maliyet', simge: 'box', islem: 'finans.maliyet-oku' },
      // Ayarlar ekranı hesap, oran, sabit kıymet ve düzenli ödeme tanımlarını da taşır: ekranda yazabildiği bir bölüm olan her eylem açar (3165 a).
      { anahtar: 'ayarlar', baslik: 'Ayarlar', yol: '/finans/ayarlar', simge: 'gear', islem: 'finans.ayar', veya: ['finans.hesap-yonet', 'finans.oran-yaz', 'finans.sabit-kiymet', 'finans.duzenli-odeme'] },
    ] },
  ],
} as const satisfies IkinciMenuTanimi;
