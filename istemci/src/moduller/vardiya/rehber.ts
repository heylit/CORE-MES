import type { SayfaRehberi } from '../../ortak/rota/rehber.ts';

export const rehber: readonly SayfaRehberi[] = [
  {
    yol: '/vardiya',
    ozet: 'Vardiya saatleri, tatiller, kimin hangi vardiyada olduğu, fazla mesai ve planlı duruşlar.',
    nasil: [
      '"Vardiyalar ve tatiller"de gün ve vardiyayı seçip saatleri düzenleyin; "Tarih ekle" ile kapalı günleri girin.',
      '"Vardiya başına personel"de kişileri seçip vardiyayı belirleyin, "Uygula"ya basın.',
      '"Fazla mesai"de "Fazla mesai ekle" ile kayıt açın.',
      '"Planlı duruşlar"da bakım gibi planlı duruşları girin; kapasiteden düşülür.',
      'Gelecek haftanın düzeni için "İleri tarihten"i seçin: ilk günü yazın, düzeni değiştirin, kaydedin. İlk günü gelene kadar "Bekleyen değişiklikler"den iptal edilir.',
      'Geçmişte yanlış girilmiş düzen için "Geçmişi düzelt"i seçin: günleri yazın, düzeni değiştirin, gerekçeyle kaydedin.',
      '"Günlük mesai"de o gün mesaide olanları görün.',
    ],
    sinirlar: [
      'Düzenleme vardiya yetkisi, planlı duruş girme ayrı yetki ister.',
      'Geçmiş tarihli takvim değişikliği yalnız geçmişi düzeltme yetkisiyle yapılır.',
      'Resmî tatiller ve bayramlar İK ayarlarından girilir; burada görünür, değişmez.',
    ],
    sozcukler: ['vardiya', 'mesai', 'fazla mesai', 'tatil', 'bayram', 'planlı duruş', 'takvim'],
  },
];
