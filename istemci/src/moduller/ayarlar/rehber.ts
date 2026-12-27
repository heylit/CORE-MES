import type { SayfaRehberi } from '../../ortak/rota/rehber.ts';

export const rehber: readonly SayfaRehberi[] = [
  {
    yol: '/ayarlar',
    ozet: 'Kurum logosu, sayfa açma-kapama, onay ve numara kuralları, bağlantılar, yetkiler, yedek ve güncelleme.',
    nasil: [
      'Ayarlar solda 14 bölümdedir; bölümü seçin, konunun başlığına basıp açın. Telefonda önce bölüm listesi gelir.',
      'Yerini bilmediğiniz ayarı üstteki arama kutusuna kendi sözcüğünüzle yazın: "yedek", "kdv", "sessiz saat".',
      'Anahtarlar basınca kaydeder; yazı ve sayılarda çıkan "Kaydet" düğmesine basın. "Varsayılana dön" ilk değeri geri getirir.',
      '"Değiştirilenler" varsayılanından farklı ayarları tek listede gösterir.',
      'Bakım bölümünde "Şimdi yedek al"; Güncelleme konusunda "Paket yükle" ile .tmip paketini yükleyip "Uygula".',
      'Yetki ve güvenlik bölümünde rol ya da kişi seçip işlemleri açın, kapatın; "Rol ekle" ile yeni rol açın.',
    ],
    sinirlar: [
      'Yetki değişikliğini yalnız tam yetkili rol yapabilir.',
      'Kullanılan rol ve yerleşik rol silinmez; tam yetkili rolün kopyası açılmaz.',
      'Sayfa kapatmak yalnız gizler; numara kalıbı değişikliği yalnız yeni kayıtları etkiler.',
      'Güncellemeden önce yedek alınır; sorun olursa önceki sürüme dönülür.',
    ],
    sozcukler: ['ayar', 'logo', 'yedek', 'güncelleme', 'yetki', 'numara', 'karşılama'],
  },
];
