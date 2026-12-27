import type { SayfaRehberi } from '../../ortak/rota/rehber.ts';

export const rehber: readonly SayfaRehberi[] = [
  {
    yol: '/etiket-merkezi',
    ozet: 'Bekleyen etiketleri basar, listeden seçilen kayıtların etiketini toplu basar, herhangi bir kaydın etiketini kodla ya da yazıyla bulup yeniden basar.',
    nasil: [
      'Basılacaklar listesinden etikete dokunun, önizlemesine bakın ve "Bas" deyin; aynı türün hepsi "Hepsini bas" ile gider.',
      '"Seçerek bas" sekmesinde türü seçin (raf, yer, makine yeri, malzeme kodu, depodaki malzeme, üretim lotu, hatalı parça, sevk kolisi), basılacakları işaretleyin ve "Bas" deyin. "Yalnız hiç basılmayanlar" işaretliyse basılmış olanlar gizlenir.',
      'Listede olmayan kayıt için kutuya numarayı yazın ya da "Okut" ile kodu okutun. Okutmak yalnız bulur, basmaz.',
      'Hatalı parçanın lotuna malzeme kartı basılmaz; "Hatalı parça etiketini aç" doğru etikete götürür.',
      'Yazıcı bu cihazda ölçü başına bir kez seçilir ("Yazıcılar" ya da "Değiştir").',
      'Etiket yazıcıdan çıkmadıysa "Çıkmadı" deyin; kayıt Basılacaklar\'a döner. Toplu basımda bütün baskı geri alınır, tek tek ayrılmaz.',
      'Yeni yazıcıda önce Yazıcılar sayfasından "Deneme bas" ile deneme etiketi basın.',
      'Etiket yazıcısı yoksa Windows yazdırmada kâğıdı "A4 kâğıt" seçin; etiketler yan yana basılır, kesik çizgiden kesilir. Yazdırma penceresinde ölçek %100 olmalı.',
      'Windows yazdırma kurulumu: yazıcının sürücüsünü kurun ve sürücüde kâğıt boyutunu etiket boyutuna eşitleyin.',
    ],
    sinirlar: [
      'Bir seferde en çok 200 kayıt ve 500 etiket basılır; 20 etiketten çoğunda önce sorulur.',
      'Etiket son on dakikada basıldıysa ikinci etiketten önce sorulur; yeniden basılan etikette kaçıncı basım olduğu yazar.',
      'Windows yazdırmada etiketin çıktığı bilinmez; yazıcının başında kontrol edin.',
    ],
    sozcukler: ['etiket', 'zebra', 'argox', 'zpl', 'yazıcı', 'qr', 'yazdır', 'usb', 'raf etiketi', 'toplu etiket'],
  },
];
