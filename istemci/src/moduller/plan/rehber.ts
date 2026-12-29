import type { SayfaRehberi } from '../../ortak/rota/rehber.ts';

export const rehber: readonly SayfaRehberi[] = [
  {
    yol: '/plan',
    ozet: 'Emirlerin hangi tezgâhta, ne zaman yapılacağını planlar; planı canlıya alıp atölyeye gönderir.',
    nasil: [
      '"Kokpit"te emirleri ve plan bitişlerini görün. Henüz tezgâhı ve saati olmayan emir "Plansız" yazar.',
      'Yeni emre yer bulmak için üstteki "Plan" menüsünden (telefonda oynat simgeli düğme) "Plansızları yerleştir"e basın; planda olan işlerin sırası korunur, saatleri kayabilir.',
      'Adet, süre ya da rota değiştiyse aynı menüden "Planı güncelle"ye basın.',
      'Değişikliği önce yalnız siz görürsünüz. Üstteki "Canlıya al"a basın, neyin değiştiğini okuyun, sonra penceredeki "Canlıya al" ile atölyeye gönderin.',
      'Malzeme eksiğine "Malzeme ve fason"dan, tezgâh yüküne "Kapasite"den, siparişlere "Satış siparişleri"nden bakın.',
      'Bir ürünün bütün rotasının on iki ay yetişip yetişmediğini "Ürün kapasite planı" gösterir.',
    ],
    sinirlar: [
      'Plan yazmak ve canlıya almak ayrı yetkilerdir; canlıya alamayan planı "Onaya gönder" ile onaya gönderir.',
      'Başlamış ve kilitli iş planı güncelleyince yerinde kalır.',
    ],
    sozcukler: ['plan', 'planlama', 'tezgah', 'kokpit', 'çizelge', 'gantt', 'canlıya al', 'plansız', 'termin', 'iş sırası', 'kapasite', 'yük'],
  },
];
