import type { KayitTuru } from '#paylasilan/sozlesme/etiket-merkezi.ts';

// Olaydan doğan etiket işleri: hangi olayda, hangi ekranda düğme çıkar, hangi etiket, kaç kopya, Basılacaklar'a düşer mi ve olay
// ekranındaki düğme tek dokunuşla basabilir mi (2916 a). Sunucu hiçbir etiketi kendiliğinden basmaz; kişi düğmeye basar. İstisna malzeme
// etiketidir (4404: "Etiket bas ve teslim et" teslimin etiketini bu cihazın varsayılan yazıcısına basar). Üretim lotunun
// malzeme kartı da (4706) lotu doğuran ekranda basılır. Refakat kartının kâğıdı isteğe bağlıdır (4595 a), emrin ayrıntısından basılır.
// Liste depodaki düğmelerden çıkarılmıştır (EtiketMerkeziDugmesi ve `/etiket-merkezi?tur=` bağlantıları); yeni düğme eklenince buraya da
// satır eklenir, test her kayıt türünün listede olduğunu bekler.
export interface OtomatikIs {
  anahtar: string;
  olay: string;
  tur: KayitTuru;
  ekranlar: readonly { ad: string; yol: string }[];
  kopya: string;
  basilacaklar: boolean;
  // Olay ekranındaki düğme cihaz varsayılanıyla Etiket Merkezi'ni açmadan basar mı.
  tekDokunus: 'evet' | 'basilacaklarda' | 'hayir';
  // tekDokunus 'hayir' ise neden (kullanıcıya görünür).
  neden?: string;
}

export const OTOMATIK_ISLER: readonly OtomatikIs[] = [
  {
    anahtar: 'mal-kabul', olay: 'Mal kabul kaydedilince', tur: 'mal-kabul', kopya: 'Lot başına 1', basilacaklar: true, tekDokunus: 'evet',
    ekranlar: [{ ad: 'Stok · Mal kabul', yol: '/stok/mal-kabul' }, { ad: 'Mal kabul ayrıntısı', yol: '/stok/mal-kabul' }],
  },
  {
    anahtar: 'lot', olay: 'Tek lot (ayrıntıdan)', tur: 'lot', kopya: '1', basilacaklar: false, tekDokunus: 'evet',
    ekranlar: [{ ad: 'Stok · Malzeme ayrıntısı', yol: '/stok' }, { ad: 'Mal kabul yapılanlar', yol: '/stok/mal-kabul' }],
  },
  {
    anahtar: 'konum', olay: 'Konum açılınca ya da kodu değişince', tur: 'konum', kopya: '1', basilacaklar: false, tekDokunus: 'evet',
    ekranlar: [{ ad: 'Stok · Konumlar', yol: '/stok/konumlar' }, { ad: 'Raf matrisi, zemin ızgarası', yol: '/stok' }],
  },
  {
    anahtar: 'malzeme', olay: 'Malzeme kodu etiketi (raf, kutu)', tur: 'malzeme', kopya: '1', basilacaklar: false, tekDokunus: 'evet',
    ekranlar: [{ ad: 'Stok · Malzemeler', yol: '/stok/malzemeler' }, { ad: 'Hızlı işlem', yol: '/stok' }],
  },
  // 4706: üretim lotunun kâğıdı malzeme kartıdır. Lotu doğuran ekran basar; yazıcı yoksa ya da hata verirse Basılacaklar'da kalır.
  {
    anahtar: 'malzeme-karti', olay: 'Üretim lotu doğunca (hazırlık, teslim, bölme, hatalı ayırma)', tur: 'malzeme-karti', kopya: 'Lot başına 1', basilacaklar: true, tekDokunus: 'evet',
    ekranlar: [{ ad: 'Stok · Hazırlık, Bitir ve Teslim et', yol: '/stok/hazirlik' }, { ad: 'Stok · Üretim lotları, Böl', yol: '/stok/uretim-lotlari' }, { ad: 'Üretim Terminali · Hatalı', yol: '/arkon' }],
  },
  // 4595 a, 4706: refakat kartının kâğıdı isteğe bağlıdır; işler malzeme kartıyla ilerler.
  {
    anahtar: 'refakat', olay: 'Refakat kartı istenince (elle)', tur: 'refakat-partisi', kopya: '2 (Kopya 1/2, 2/2)', basilacaklar: true, tekDokunus: 'basilacaklarda',
    ekranlar: [{ ad: 'Üretim emri · Refakat kartları, Bas', yol: '/uretim-emirleri' }],
    neden: 'Kart kendiliğinden basılmaz; kâğıt isteğe bağlıdır, Basılacaklar\'dan ya da emrin ayrıntısından basılır.',
  },
  // 4404: istasyona yolda açılan her teslim malzeme etiketidir; yazıcı yoksa ya da hata verirse Basılacaklar'da kalır.
  {
    anahtar: 'teslim', olay: 'Teslim açılınca ya da parça çekilince', tur: 'teslim', kopya: 'Teslim başına 1', basilacaklar: true, tekDokunus: 'evet',
    ekranlar: [
      { ad: 'Üretim Terminali · Çıkan sepet', yol: '/arkon' }, { ad: 'Okut · Elimdekiler sepeti, Teslim et', yol: '/stok' },
      { ad: 'Stok · Hazırlık (teslim)', yol: '/stok/hazirlik' }, { ad: 'Malzeme · Teslim et', yol: '/stok' },
    ],
  },
  // 4570: sonraki adımı aynı istasyonda ya da fason olan üretim satırı teslimsiz etiketlenir. 4652 D2: yazıcı yoksa ya da baskı düşerse
  // etiket Basılacaklar'da bekler; satırdaki Yeniden bas da kalır.
  {
    anahtar: 'uretim-etiketi', olay: 'Sepetteki satırda Etiket bas (teslimsiz)', tur: 'uretim-etiketi', kopya: 'Etiket başına 1', basilacaklar: true, tekDokunus: 'evet',
    ekranlar: [{ ad: 'Üretim Terminali · Çıkan sepet', yol: '/arkon' }, { ad: 'Okut · Elimdekiler sepeti', yol: '/stok' }],
  },
  // 4596: açılış sayımında her palet kaydedilince cihazın yazıcısına basılır; yazıcı yoksa satırdaki Bas Etiket Merkezi'ni açar.
  {
    anahtar: 'acilis-satiri', olay: 'Açılış sayımında palet kaydedilince', tur: 'acilis-satiri', kopya: 'Palet başına 1', basilacaklar: false, tekDokunus: 'evet',
    ekranlar: [{ ad: 'Stok · Açılış sayımı', yol: '/stok/acilis-sayimi' }],
  },
  {
    anahtar: 'kalite-durum', olay: 'Kalite kararı verilince', tur: 'kalite-durum', kopya: '1', basilacaklar: true, tekDokunus: 'basilacaklarda',
    ekranlar: [{ ad: 'Kalite Merkezi · Form belgesi', yol: '/kalite-merkezi' }],
    neden: 'Formdaki düğme Etiket Merkezi\'ni açar.',
  },
  {
    anahtar: 'hatali-parca', olay: 'Terminalde parça hatalı ayrılınca ya da karar değişince', tur: 'hatali-parca', kopya: '1', basilacaklar: true, tekDokunus: 'evet',
    ekranlar: [{ ad: 'Üretim Terminali · Hatalı', yol: '/arkon' }],
  },
  {
    anahtar: 'sevk-koli', olay: 'Ürün sevke hazırlanınca', tur: 'sevk-koli', kopya: 'Koli sayısı kadar (n/N)', basilacaklar: false, tekDokunus: 'hayir',
    ekranlar: [{ ad: 'Sevkiyat · Tüm işler', yol: '/sevkiyat' }], neden: 'Koli sayısı her seferinde girilir.',
  },
  {
    anahtar: 'istasyon', olay: 'İstasyonun stok konumu açılınca', tur: 'istasyon', kopya: '1', basilacaklar: false, tekDokunus: 'hayir',
    ekranlar: [{ ad: 'İstasyonlar', yol: '/istasyonlar' }], neden: 'İstasyonlar düğmesi Etiket Merkezi\'ni açar.',
  },
  {
    anahtar: 'raf', olay: 'Fabrika Haritası\'nda raf kurulunca', tur: 'raf', kopya: '1', basilacaklar: false, tekDokunus: 'hayir',
    ekranlar: [], neden: 'Raf Etiket bas sayfasında seçilir.',
  },
];

// Katalogda olup henüz basılamayan türler (etiket_merkezi_etiket_turu durumu "Yapılacak").
export const YAPILACAK_ISLER: readonly { ad: string; olay: string }[] = [
  { ad: 'Kalibrasyon etiketi', olay: 'Ölçü aletinin kalibrasyonu uygun kaydedilince' },
  { ad: 'Seri no etiketi', olay: 'Parçaya seri no verilince' },
  { ad: 'Fason gidiş etiketi', olay: 'Parça fasona gönderilince' },
];
