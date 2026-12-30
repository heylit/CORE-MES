import type { SayfaRehberi } from '../../ortak/rota/rehber.ts';

export const rehber: readonly SayfaRehberi[] = [
  {
    yol: '/uretim-emirleri',
    ozet: 'Açık ve biten üretim emirlerini izler, yeni emir, rework, telafi ve ek adımı buradan açarsınız.',
    nasil: [
      'Açık emirler gelir. "Filtre" düğmesinden "Bekleyen işi olan" ya da "Biten"i seçin; durum, işaret ve adımla daraltın.',
      'Satırdaki adım simgesine basın; o adımın durumu, son durumu ve hazırlığı açılır. Satırın önündeki okla bütün adımlar listelenir.',
      'Emirde ve adımda Durum ile Son durum hücresine basıp elle yazın. Durum kendiliğinden hesaplanır; elle yazdığınızı "Otomatik" ile kaldırırsınız.',
      'Birçok adıma birden yazmak için "Toplu seç"e basın, adımları işaretleyin, durumu ya da hazırlık maddesini seçin; yazmadan önce sayım gösterilir.',
      'Satıra ya da emir numarasına basın; emrin ayrıntısı açılır.',
      '"Malzeme" sekmesindeki "Malzeme refakat kartları" bölümünde her kartın malzemesini, lotunu, verilen miktarı ve şimdi nerede olduğunu görün; kâğıdı isterseniz yazıcı düğmesi Etiket Merkezi\'ni açar, iş için gerekmez.',
      'Refakat kartının satırına basın; kart Stok › Malzeme akışı\'nda seçili açılır (yeri, sıradaki adımı ve işlemleri orada).',
      'Biten emirde sarfı ve çıktıyı görün; eksik varsa "Eksikleri teslim al". Stoğa işleme Reçete ve Rota\'daki emirdedir.',
      '"Yeni üretim emri" düğmesi dört işi açar: yeni emir, rework, telafi, ek adım. Son üçünde önce ilgili üretim emrini seçin; aynı işler emrin kendi sayfasındaki menüdedir.',
      'Filtre "Bekleyen işi olan" iken satırda kalitenin rework önerileri, operasyonu boş rework adımları ve hurda ya da red yüzünden telafi isteyen emirler görünür. Öneriyi "İncele ve onayla" ile açın; onaylayın ya da nedenini yazıp kaliteye geri verin.',
    ],
    sinirlar: [
      'Rework ve ek adım Reçete ve Rota yetkisi, telafi emri emir açma yetkisi ister. "Bekleyen iş" sütununda yalnız yapabileceğiniz işler görünür.',
      'Refakat kartı depoda açılır (lot emre ayrılınca); burada yalnız görülür ve basılır. Bölüm stok okuması olana görünür.',
    ],
    sozcukler: ['emir', 'iş emri', 'refakat', 'etiket', 'tamamla', 'adım durumu', 'son durum', 'rework', 'telafi', 'ek adım'],
  },
];
