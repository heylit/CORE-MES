import type { SayfaRehberi } from '../../ortak/rota/rehber.ts';

export const rehber: readonly SayfaRehberi[] = [
  {
    yol: '/taleplerim',
    ozet: 'Satın Alma > Talepler: ön talepler ve bütün talepler tek tabloda; talep açar, her talebin adımlarını ve geçmişini görürsünüz.',
    nasil: [
      '"Yeni talep"e basın; açılan formda türü seçin: "Malzeme" ya da "Hizmet".',
      'Kartı arayıp seçin; listede yoksa "Adıyla yazın" ile kalem adı ve birim girin.',
      'Miktarı girin, gerekirse "Kalem ekle"; ihtiyaç tarihini yazıp "Talebi gönder"e basın.',
      'Onay bekleyen talebi "Talep onayında" süzgecinde bulun; onaylanınca "Satın almada"ya geçer. Reddedilirse talebin sayfasında ret notunu okuyun, düzenleyip yeniden gönderin.',
      'Ön talep satırında "Talebe çevir" formu doldurur; talebe basınca kalemler, teklifler, siparişler ve geçmiş açılır.',
    ],
    sinirlar: [
      'Herkesin talebi görünür; başkasının talebinde fiyat, firma ve tedarikçi görünmez. RFQ ve sipariş numarası satın alma yetkisiyle açılır.',
      'Kartsız kalem, malzeme kartı bağlanmadan siparişe dönmez.',
    ],
    sozcukler: ['talep', 'satın alma', 'istek', 'sipariş', 'malzeme iste'],
  },
  {
    yol: '/satin-alma',
    ozet: 'Gelen talepler için teklif toplar, karşılaştırır, onaya gönderir ve siparişi izler.',
    nasil: [
      'Talepleri "Talepler"de görün; her talebin yanında o adımın tuşu durur ("Teklif al", "Teklifi onayla", "Siparişe çevir").',
      '"Teklif al" karşılaştırma tablosunu açar. Tedarikçi ekleyin; gelen fiyatı, terminini, vadesini ve teslimat türünü kalemin kutusuna dokunup formda girin. Çok kalemde "Toplu giriş" Excel gibidir, kopyalanan blok yapışır.',
      'CORE öneriyi gösterir, seçmez. Kutunun dairesine dokunup seçin; kalemleri tek tek ya da hep birlikte onaya gönderin. Ayrı giden kalem aynı numaranın ekini alır (örnek: 041-2).',
      'Onaylayan hepsini onaylar, işaretini kaldırdığı kalemi notuyla geri gönderir ya da hepsini reddeder.',
      'Onaylanmış talepte yanlış varsa talebin üç nokta menüsünden "Onayı kaldır"a basıp gerekçe yazın. Sonra "Düzenle" ile düzeltip "Kaydet ve yeniden onaya gönder"e basın.',
      'Fason işleri "Dış operasyonlar"da izleyin.',
    ],
    sinirlar: [
      'Teklif ve sipariş işlemleri ile onay ayrı yetkilerdir; ayar açıksa kararı veren onaylayamaz.',
      'Siparişe geçmek için onaylı karar gerekir.',
      'Onayı kaldırılan talep yeniden onaylanana kadar teklif ve sipariş adımları durur; teklifler silinmez. Sipariş verilmişse önce talebin teklif sayfasında "Düzenlemeye aç" ile onu kaldırın.',
      '"Teslim alındı" elle yazılmaz; stoktaki mal kabulden gelir.',
    ],
    sozcukler: ['teklif', 'sipariş', 'tedarikçi', 'onay', 'fason', 'alım'],
  },
];
