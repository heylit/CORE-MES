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
      'Başlığın altındaki sekmelerden bölümü seçin: Üretim (Tablo, İş panosu, Sıra), Raporlar.',
      'Tablo\'da işin ayrıntısından "Hazırlığı aç" ile iş paketini açın; teknik resmi ya da modeli ekleyin ("Çizim Merkezi\'nden ekle").',
      '"Kontrol planı"nda ölçüleri onaylayın, "Adım ekle" ile operasyon adımı ekleyin.',
      '"Gönderim öncesi kontrol"den geçin, "Önizle", sonra "Terminale gönder". Geri almak için "Operatörden geri çek".',
    ],
    sinirlar: [
      'Yeni paket yalnız üretim emri açılınca oluşur.',
      'Karara bağlanmış kalite kaydını yalnız kararı veren rol ve yönetici değiştirir.',
      'Bölümler yetkiye göre görünür.',
    ],
    sozcukler: ['hazırlık', 'iş paketi', 'kontrol planı', 'bakım', 'anomali', 'pano'],
  },
  {
    yol: '/kuyruk',
    ozet: 'İstasyonların iş sıralarını salt okunur gösterir.',
    nasil: [
      'Her istasyon bir şerittir; iş sayısı ve tahmini bitiş yazar.',
      'Üstteki iş merkezi düğmeleriyle ("Tümü" ya da merkez adı) süzün.',
      'Bitmiş işler için "Tamamlananları göster"i işaretleyin.',
      'Kartlardaki "Acil", "Gecikecek", "Planlı duruşta" işaretlerine bakın.',
    ],
    sinirlar: [
      'Sıra burada değiştirilemez; sıralama Üretim > Sıra\'da plan yetkisiyle yapılır.',
      'Tahmin kalan adet ve çevrim süresinden hesaplanır; vardiya, mola ve planlı duruşlar dahildir.',
    ],
    sozcukler: ['sıra', 'iş sırası', 'plan', 'tahmini bitiş'],
  },
];
