import type { SayfaRehberi } from '../../ortak/rota/rehber.ts';

export const rehber: readonly SayfaRehberi[] = [
  {
    yol: '/uretim-terminali',
    ozet: 'Operatörün makinedeki işi başlattığı, parça saydığı, duruş ve yardım çağırdığı ekran.',
    nasil: [
      'Alttaki şeritte "Teslim al" ile gelen malzemeyi alın, sonra büyük tuşa basın: "İşi Başlat".',
      'Hedef dolunca aynı büyük tuş "Hedef doldu, işi bitir" olur: basılı tutun, sonra "Etiket bas ve teslim et".',
      'Malzeme kartını ya da etiketini okutunca yoldaki malzeme alınır ve o işin adımı açılır. Malzeme istasyondaysa iş kart okutmadan da başlar; aynı malzemeden iki lot varsa hangisi olduğu sorulur.',
      'Parça saymak için "İyi +1"; hatalı çıkan parça için "Hatalı" (nedeni sorulur); çok adet için "Toplu giriş".',
      'Hatalı parçanın kırmızı etiketi çıkmadıysa "Etiketler" penceresindeki "Hatalı parçalar" bölümünden "Hatalı etiketini yazdır"a basın.',
      'Hatalı parçayı kaliteye götürürken sayaç kartındaki "kaliteye teslim edilmedi" yazısına dokunup "Kaliteye teslim et"e basın; kalite karantina alanını seçerek teslim alır.',
      'Makine durunca "Durdur"a, sonra nedene dokunun; hemen kaydedilir, yanlışsa bildirimden "Geri al". Makine çalışınca "Devam et".',
      'Yardım için zil düğmesiyle "Andon çağrısı" açın; çözülünce "Çözüldü · kapat".',
      'Vardiya sonunda sağ üstteki adınıza dokunun: "Vardiya özeti ve devir" > "Vardiyayı devret".',
    ],
    sinirlar: [
      'Başlatma, sayım ve bitirme üretim kaydı yetkisi ister.',
      'İlk parça kalite onayı olmadan seri üretim başlamaz; bitmiş işte sayı değişmez.',
      'Ayarlarda "Operatöre yalnız canlı plandaki iş düşer" açıksa rotalı iş, canlı planda bu istasyona yerleşmeden başlatılamaz; kapalıyken (varsayılan) terminale gönderilen iş plansız da başlatılır. Çoğu işlemde kısa süre "Geri al" çıkar.',
    ],
    sozcukler: ['operatör', 'malzeme kartı', 'okut', 'sayım', 'hurda', 'duruş', 'andon', 'başlat', 'bitir', 'vardiya devri'],
  },
  {
    yol: '/arkon',
    ozet: 'İş paketi (resim, kontrol planı, adımlar) hazırlanıp operatöre gönderilir; üretim tablosu, bakım ve raporlar buradadır.',
    nasil: [
      'Başlığın altındaki sekmelerden bölümü seçin: Üretim (Tablo, İş panosu), Raporlar.',
      'Tablo\'da işin ayrıntısından "Hazırlığı aç" ile iş paketini açın; teknik resmi ya da modeli ekleyin ("Çizim Merkezi\'nden ekle").',
      '"Kontrol planı"nda ölçüleri onaylayın, "Adım ekle" ile operasyon adımı ekleyin.',
      '"Gönderim öncesi kontrol"den geçin, "Önizle", sonra "Terminale gönder".',
      'Hazır işi paketi açmadan göndermek için Tablo\'da işin satırındaki "Gönder"e basın; başlamamış iş aynı yerdeki "Geri çek" ile terminalden alınır.',
      'Birden çok iş için Tablo\'da satır başındaki kutuları işaretleyin ya da "Gönderilecekleri seç"e basın; alttaki çubuktan gönderin ya da geri çekin.',
    ],
    sinirlar: [
      'Yeni paket yalnız üretim emri açılınca oluşur.',
      'İstasyonu atanmamış iş gönderilemez. Fason ve kaynağında muayene adımı terminale gitmez, tabloda görünmez.',
      'Hazırlık şablonunda "Terminale gönderildi" maddesini kapatmak yalnız denetimi kaldırır; iş yine terminale gönderilir.',
      'Karara bağlanmış kalite kaydını yalnız kararı veren rol ve yönetici değiştirir.',
      'Bölümler yetkiye göre görünür.',
    ],
    sozcukler: ['hazırlık', 'üretim hazırlık', 'terminale gönder', 'gönder', 'geri çek', 'toplu seç', 'iş paketi', 'kontrol planı', 'bakım', 'anomali', 'pano'],
  },
  {
    yol: '/kuyruk',
    ozet: 'İş panosu: bütün açık işler tek tahtada; istasyona, makineye, kişiye ya da duruma göre dizilir.',
    nasil: [
      '"Sütunlar"dan dizilişi seçin: İstasyon, Makine, Kişi ya da Durum.',
      'İşe basın: ayrıntı, malzeme, sıra düğmeleri ve "Başka yere ver" açılan pencerededir.',
      'Kartı sürükleyerek sırasını değiştirin; Makine ve Kişi sütunlarında başka sütuna bırakınca iş oraya verilir. Telefonda karta uzun basın.',
      'Üstteki sayılara ("Teslim al", "Malzeme iste", "Teslim et", "Hazırlık eksik") basınca yalnız o işler kalır.',
      'Sağ üstteki menüde "Planla karşılaştır", "Tamamlananları göster" ve "Planlı duruşlar" vardır.',
    ],
    sinirlar: [
      'Durum sahadan gelir: Durum sütunlarında kart sürüklenmez.',
      'Sırayı ve yeri yalnız yetkisi olan değiştirir; operatör yalnız Durum sütunlarını görür.',
      'Tahmin kalan adet ve çevrim süresinden hesaplanır; vardiya, mola ve planlı duruşlar dahildir.',
    ],
    sozcukler: ['sıra', 'iş sırası', 'iş panosu', 'kanban', 'plan', 'tahmini bitiş'],
  },
];
