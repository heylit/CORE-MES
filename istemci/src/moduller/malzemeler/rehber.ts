import type { SayfaRehberi } from '../../ortak/rota/rehber.ts';

export const rehber: readonly SayfaRehberi[] = [
  {
    yol: '/malzemeler',
    ozet: 'Her malzeme ve hizmet için tek kart tutar; kartlar aranır, açılır, onaylanır ve etiketlenir.',
    nasil: [
      '"Katalog"da malzemeyi yazdığınız gibi arayın; kart varsa onu kullanın.',
      'Kart açılınca üstteki sayılar stoğu, işlere ayrılanı ve geleni gösterir; sayıya basınca ayrıntısı açılır.',
      '"Stok ve ihtiyaç" sekmesindeki "Gidecek", malzemenin verileceği açık işleri ve toplam eksiği gösterir.',
      'Kart yoksa "Yeni kart"a basın; bilgileri kontrol edip kaydedin, kart onaya gider.',
      'Değişiklik için "Düzenle"; tekrar açılmış kart için "Birleştir", kullanılmayan kart için üç nokta menüsünden "Pasife al".',
      'Ayrıntılı anlatım sayfanın "Kılavuz" sekmesindedir.',
    ],
    sinirlar: [
      'Kart açmak ve onaylamak ayrı yetkilerdir; gönderen kendi kartını onaylayamaz.',
      'Kart silinmez, pasife alınır; kod hiç değişmez.',
      'Alış fiyatları finans yetkisiyle, işlerin ihtiyacı ve eksik Planlama yetkisiyle görünür.',
    ],
    sozcukler: ['malzeme', 'hizmet', 'kart', 'katalog', 'hammadde', 'kod', '360', 'stok', 'lot', 'sipariş', 'fiyat'],
  },
];
