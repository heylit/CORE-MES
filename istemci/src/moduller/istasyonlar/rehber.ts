import type { SayfaRehberi } from '../../ortak/rota/rehber.ts';

export const rehber: readonly SayfaRehberi[] = [
  {
    yol: '/istasyonlar',
    ozet: 'İş merkezlerini, istasyonları, makineleri, personel atamalarını ve operasyon tiplerini tanımlar.',
    nasil: [
      'Tesis tablosunda iş merkezi grup başlığı, istasyon satırdır; satırın okuna basınca makineleri açılır.',
      '"İstasyon" düğmesiyle istasyon ekleyin. Yeni iş merkezi, yeni makine ve çoklu ekleme tablo seçeneklerindedir.',
      'Makinelerle çalışmak için "Makineler" süzgecini seçin; işaretlediklerinizi birlikte taşıyın, durum verin ya da pasife alın.',
      '"Düzenle" hücreleri açar, değer alandan çıkınca kaydedilir; "Bitti" kapatır.',
      'Personel\'de satıra basınca kişinin kartı açılır; istasyona, makineye ya da ekibe oradan atanır. Ekipler ve vardiya kadrosu aynı sayfanın sekmeleridir.',
      'Yetkinlik\'te düzey hücrede seçilir; birden çok kişiye vermek için satırları işaretleyin. Bitiş ve dayanak Liste sekmesindedir.',
    ],
    sinirlar: [
      'Ekleme ve düzenleme istasyon yazma yetkisi ister.',
      'Kullanımdaki kayıt silinmez, pasife alınır; pasif kişi istasyona atanamaz.',
      'Kişinin iş merkezi kısıtı boşsa her iş merkezinde çalışabilir.',
    ],
    sozcukler: ['makine', 'tezgah', 'iş merkezi', 'atama', 'yetkinlik', 'ekip', 'operasyon tipi'],
  },
];
