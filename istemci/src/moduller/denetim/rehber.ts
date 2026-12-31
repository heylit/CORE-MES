import type { SayfaRehberi } from '../../ortak/rota/rehber.ts';

export const rehber: readonly SayfaRehberi[] = [
  {
    yol: '/denetim',
    ozet: 'Sistemde kimin, ne zaman, hangi işlemi yaptığını gösteren salt okunur kayıt defteri.',
    nasil: [
      '"Kişi", "Başlangıç", "Bitiş", "Modül" ve "Komut" süzgeçlerini seçin; "Temizle" sıfırlar. Telefonda "Süzgeçler" düğmesiyle açılır.',
      'Listede işlem yetki adıyla, kayıt adıyla görünür (ör. "Üretim emri 41"); teknik komut satır ayrıntısındadır.',
      'Satıra tıklayın; yan pencerede ayrıntı açılır.',
      '"Kalite kayıtları" listesi uygunsuzluk, DÖF, muayene, lot, form ve öteki kalite kayıtlarında kimin neyi değiştirdiğini gösterir; numara kaydı açar, "CSV indir" süzülen bütün satırları indirir.',
      'Kayıt ekranındaki "Geçmiş" düğmesi bu sayfayı o kaydın değişiklikleriyle açar; "Bütün değişiklikler" süzgeci kaldırır.',
      '"Görünüm"den "Değişiklikler"i seçin: üretim emri, iş emri, sipariş satırı, malzeme kartı, firma, rota, iş merkezi, istasyon, makine, kişi kartı, stok ayarı ve konumu, yetki ve ayar kayıtlarında hangi alanın neyden neye değiştiği listelenir. Kayıt sütunundaki numara o kaydı açar.',
    ],
    sinirlar: [
      'Kalite denetimleri (ISO 9001, müşteri, iç denetim) bu sayfada değil, Kalite grubundaki Denetim sayfasındadır.',
      'Kayıt değiştirilemez ve silinemez.',
      '8 Ekim 2026 öncesi satırlarda modül ve işlem adı yoktur; komut gösterilir.',
      'İçeriği ve eski/yeni değeri görmek ayrı yetki ister; parola ve PIN "[gizli]" görünür.',
    ],
    sozcukler: ['log', 'kayıt defteri', 'iz', 'kim yaptı', 'eski değer', 'değişiklik geçmişi', 'değişiklik izi'],
  },
];
