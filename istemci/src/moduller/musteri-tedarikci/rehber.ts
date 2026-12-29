import type { SayfaRehberi } from '../../ortak/rota/rehber.ts';

export const rehber: readonly SayfaRehberi[] = [
  {
    yol: '/musteri-tedarikci',
    ozet: 'Müşteri, tedarikçi ve fason firmaların kartını ve adreslerini tutar; öteki sayfalar firmayı buradan alır.',
    nasil: [
      'Üstteki süzgeçten bakacağınızı seçin: Tümü, Müşteri, Tedarikçi, Fason, Pasif. Sütunlar süzgece göre değişir.',
      'Arama yazdıkça süzer: ad, kod (eski kodlar da), vergi no, telefon, e-posta, il, yaptığı iş ve sektör.',
      'Firmaya basınca kartı açılır; alttaki oklarla listedeki öteki firmaya geçilir. "Düzenle" aynı pencerede açılır.',
      '"Yeni firma": adı yazın, ilişkiyi seçin. Yazdıkça kayıtlı firmalar ve Logo carileri aranır; "Bilgileri al" formu doldurur.',
      'Kartta "Eksik bilgi" yazıyorsa "Tamamla" eksik alanları açar.',
      'Yalnız pasif müşterileri görmek için Pasif süzgecini seçin, İlişki sütununu "Müşteri" ile süzün.',
      'Bir işi yapan bütün firmalar için işin adını aramaya ya da "Ne yapar, ne satar" başlığındaki metin kutusuna yazın.',
    ],
    sinirlar: [
      'Yazmak firma yazma yetkisi ister.',
      'Logo\'ya bağlanınca firmanın kodu Logo cari kodu olur, eski kod kartta kalır ve aramada bulunur; bağlı firmanın kodu değiştirilemez; bir firmaya en çok 50 adres eklenir.',
      'Yalnız tedarikçi yapılan firmanın müşteri sınıfı silinir.',
    ],
    sozcukler: ['firma', 'cari', 'müşteri', 'tedarikçi', 'fason', 'adres'],
  },
];
