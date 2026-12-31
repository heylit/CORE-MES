import type { SayfaRehberi } from '../../ortak/rota/rehber.ts';

export const rehber: readonly SayfaRehberi[] = [
  {
    yol: '/kalite-merkezi',
    ozet: 'Muayene, uygunsuzluk (NCR), DÖF / 8D, ölçüm analizi ve kalite belgelerinin tek merkezi.',
    nasil: [
      'Beş bölüm vardır: İşler, Parça ve resim, Uygunsuzluk, Ölçü aletleri, Kayıtlar ve raporlar. Bölümün öteki sayfaları başlığın üstündeki sekmelerdedir.',
      'Bekleyen iş İşler bölümündedir. Giriş, ara ve son kontrol kaydını Bekleyen muayeneler sayfasında girin; sonuçlanınca Kayıtlar ve raporlar bölümüne geçer.',
      'Karar bekleyen hatalı parça İşler listesindedir: satırında "Karar ver"e basın, karar ve ciddiyeti seçip yazın.',
      'Rework kararı planlamaya öneri olarak gider; planlama onaylayana kadar parça hatalı kalır. Geri verilirse nedeni karar penceresinde yazar, yeniden karar verirsiniz.',
      '"Hatalı parçalar" listesindeki "Parçanın yeri" parçanın istasyonda mı, yolda mı, karantinada mı olduğunu yazar; rework istasyonu seçilen parçayı "Karar verilen" listesinden gönderin.',
      'Uygunsuz parça çıktıysa Uygunsuzluk bölümünden kayıt açın; düzeltici faaliyet aynı bölümdeki DÖF / 8D sayfasındadır.',
      'Kumpas, mikrometre gibi aletler Ölçü aletleri bölümündedir: "Alet ekle" ile yeni alet açın; alete tıklayıp "Kalibrasyon kaydet" ile tarih, sonuç ve sertifika no girin. Tür eklemek için Alet türleri sekmesini açın.',
    ],
    sinirlar: [
      'Görmek kalite okuma, kayıt girmek kalite yazma yetkisi ister. Ortak form başlığı, muayene seviyesi ve AQL Sistem Ayarları sayfasının Kalite bölümündedir.',
      'Bütün kayıtların değişiklikleri Denetim Kaydı sayfasının "Kalite kayıtları" listesindedir; tek kaydınki kendi "Geçmiş" düğmesindedir. İkisi de değiştirilemez ve silinemez.',
      'Kimin neye yetkili olduğu Personel sayfasının Sistem yetkileri bölümündedir.',
      'Kapanışından iki yıl geçen kayıt silinmez; kendi listesinin son süzgeci "Arşiv"de durur. Bu süzgeç yalnız arşivlik kayıt varsa görünür.',
      'Bir dosya en çok 50 MB olabilir; uygunsuzluk yalnız durumu "Kapalı" olunca kapanır.',
      'Kalibrasyon kaydı olan ölçü aleti silinmez, kullanım dışı bırakılır; uygunsuz sonuç aleti kullanım dışı yapar. Kaydı iptal edince alet kendiliğinden açılmaz; geçerli uygun kaydı varsa "Aleti yeniden kullanıma al" ile açılır.',
      'İleri tarihli kalibrasyon girilmez; vadeye 30 gün ya da daha az kalan alet "yaklaşan" sayılır.',
    ],
    sozcukler: ['kalite', 'muayene', 'ncr', 'döf', '8d', 'uygunsuzluk', 'aql', 'ölçüm', 'arşiv', 'kalibrasyon', 'ölçü aleti', 'mikrometre', 'kumpas', 'sertifika', 'vade'],
  },
];
