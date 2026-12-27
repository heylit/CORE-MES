import type { SayfaRehberi } from '../../ortak/rota/rehber.ts';

export const rehber: readonly SayfaRehberi[] = [
  {
    yol: '/malzeme-izi',
    ozet: 'Bir malzemenin stoktaki hâlini, açık siparişlerini, fiyatlarını, son partilerinin kalite durumunu ve gideceği işleri tek ekranda gösterir.',
    nasil: [
      '"Kod ya da ad ara" kutusuna yazıp malzemeyi seçin.',
      'Üstteki kutular stoktaki dağılımı ve siparişte gelen miktarı gösterir.',
      'En alttaki "Gidecek", malzemenin verileceği açık işleri, ayrılan miktarı ve toplam eksiği gösterir.',
      '"Stok" ve "Malzeme kartı" düğmeleri işlemi sahibinin ekranında açar.',
    ],
    sinirlar: [
      'Yalnız okur; burada kayıt değişmez.',
      'Fiyatlar finans yetkisiyle görünür.',
      'İşlerin ihtiyacı ve eksik, Planlama yetkisiyle görünür; öteki kişi yalnız ayrılan miktarı görür.',
    ],
    sozcukler: ['malzeme', '360', 'stok', 'lot', 'fiyat', 'sipariş'],
  },
];
