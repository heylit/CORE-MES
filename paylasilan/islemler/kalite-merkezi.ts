// Kalite Merkezi. Okuma tek uçtan (değişiklik akışı) yapılır; yazma kayıt ve dosya için tek işlemdir. Yedekten geri yükleme
// bütün kalite kayıtlarını değiştirdiği için ayrı işlemdir. Form onayı, uygunsuzluk ve DÖF kapanışı, tedarikçi onay durumu
// kayıt yazmayla değişmez; ayrı işlemdir (kart #1583).
export const KALITE_MERKEZI_ISLEMLERI = [
  'kalite-merkezi.oku',
  'kalite-merkezi.yaz',
  'kalite-merkezi.geri-yukle',
  'kalite-merkezi.onayla',
  // 4513: tedarikçi değerlendirme (dört göz, 4511 a): satın alma değerlendirir, Kalite onaylar; listeden çıkarılanı yalnız yönetici açar.
  'kalite-merkezi.tedarikci-gor',
  'kalite-merkezi.tedarikci-degerlendir',
  'kalite-merkezi.tedarikci-onayla',
  'kalite-merkezi.tedarikci-yeniden-ac',
  // 4877: majör ve kritik hatalı parçanın kurul imzaları; kurul-yerine hiçbir role verilmez, yetkilisi olmayan birimin yerine yönetici imzalar.
  'kalite-merkezi.kurul-kalite',
  'kalite-merkezi.kurul-uretim',
  'kalite-merkezi.kurul-satin-alma',
  'kalite-merkezi.kurul-cam',
  'kalite-merkezi.kurul-kalite-yonetim',
  'kalite-merkezi.kurul-genel-mudur',
  'kalite-merkezi.kurul-yerine',
  'kalite-merkezi.denetim-dofu-kapat',
] as const;
