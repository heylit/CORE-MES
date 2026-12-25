import type { SayfaRehberi } from '../../ortak/rota/rehber.ts';

export const rehber: readonly SayfaRehberi[] = [
  {
    yol: '/etiket-merkezi',
    ozet: 'Bekleyen etiketleri basar, herhangi bir kaydın etiketini kodla ya da yazıyla bulup yeniden basar.',
    nasil: [
      'Basılacaklar listesinden etikete dokunun, önizlemesine bakın ve "Bas" deyin; aynı türün hepsi "Hepsini bas" ile gider.',
      'Listede olmayan kayıt için kutuya numarayı yazın ya da "Okut" ile kodu okutun. Okutmak yalnız bulur, basmaz.',
      'Yazıcı bu cihazda ölçü başına bir kez seçilir ("Yazıcılar" ya da "Değiştir").',
      'Etiket yazıcıdan çıkmadıysa "Çıkmadı" deyin; kayıt Basılacaklar\'a döner.',
      'Yeni yazıcıda önce Yazıcılar sayfasından "Deneme bas" ile deneme etiketi basın.',
      'Windows yazdırma kurulumu: yazıcının sürücüsünü kurun ve sürücüde kâğıt boyutunu etiket boyutuna eşitleyin.',
    ],
    sinirlar: [
      'Etiket son on dakikada basıldıysa ikinci etiketten önce sorulur; yeniden basılan etikette kaçıncı basım olduğu yazar.',
      'Windows yazdırmada etiketin çıktığı bilinmez; yazıcının başında kontrol edin.',
    ],
    sozcukler: ['etiket', 'zebra', 'argox', 'zpl', 'yazıcı', 'qr', 'yazdır', 'usb'],
  },
];
