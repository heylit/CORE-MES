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
    ],
    sinirlar: [
      'Görmek kalite okuma, kayıt girmek kalite yazma yetkisi ister; yedekten geri yükleme ayrı yetkidir.',
      'Değişiklik izi kayıtları değiştirilemez ve silinemez.',
      'Bir dosya en çok 50 MB olabilir; uygunsuzluk yalnız durumu "Kapalı" olunca kapanır.',
    ],
    sozcukler: ['kalite', 'muayene', 'ncr', 'döf', '8d', 'uygunsuzluk', 'aql', 'ölçüm'],
  },
];
