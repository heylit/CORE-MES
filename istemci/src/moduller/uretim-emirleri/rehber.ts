import type { SayfaRehberi } from '../../ortak/rota/rehber.ts';

export const rehber: readonly SayfaRehberi[] = [
  {
    yol: '/uretim-emirleri',
    ozet: 'Açık ve biten üretim emirlerini izler, yeni emir, rework, telafi ve ek adımı buradan açarsınız.',
    nasil: [
      '"Açık emirler" ya da "Bitenler" sekmesini seçin, "Durum" listesiyle süzün.',
      'Satıra ya da emir numarasına basın; emrin ayrıntısı açılır.',
      '"Malzeme" sekmesindeki "Malzeme refakat kartları" bölümünde her kartın malzemesini, lotunu, verilen miktarı ve şimdi nerede olduğunu görün; kâğıdı isterseniz yazıcı düğmesi Etiket Merkezi\'ni açar, iş için gerekmez.',
      'Refakat kartının satırına basın; kart Stok › Malzeme akışı\'nda seçili açılır (yeri, sıradaki adımı ve işlemleri orada).',
      'Biten emirde sarfı ve çıktıyı görün; eksik varsa "Eksikleri teslim al". Stoğa işleme Reçete ve Rota\'daki emirdedir.',
      '"Yeni üretim emri" düğmesi dört işi açar: yeni emir, rework, telafi, ek adım. Son üçünde önce ilgili üretim emrini seçin; aynı işler emrin kendi sayfasındaki menüdedir.',
      '"Bekleyen işler" sekmesinde kalitenin rework önerileri, operasyonu boş rework adımları ve hurda ya da red yüzünden telafi isteyen emirler durur. Öneriyi "İncele ve onayla" ile açın; onaylayın ya da nedenini yazıp kaliteye geri verin.',
    ],
    sinirlar: [
      'Rework ve ek adım Reçete ve Rota yetkisi, telafi emri emir açma yetkisi ister. "Bekleyen işler"de yalnız yapabileceğiniz işler görünür.',
      'Refakat kartı depoda açılır (lot emre ayrılınca); burada yalnız görülür ve basılır. Bölüm stok okuması olana görünür.',
    ],
    sozcukler: ['emir', 'iş emri', 'refakat', 'etiket', 'tamamla', 'rework', 'telafi', 'ek adım'],
  },
];
