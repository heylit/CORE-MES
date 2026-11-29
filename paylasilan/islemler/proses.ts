// proses.oku: parça proses dosyasını görür (3290). Halkaların düzenlenmesi sahibi modülün kendi işlemleriyledir.
// proses.nc-yaz: parçanın NC/CAM program kaydını, takım listesini ve aparatını yazar (3800 A; yalnız yönetici ve üretim müdürü).
// proses.pfmea-yaz: parçanın PFMEA'sını başlatır ve yazar (3848-2 a; proses mühendisi, kalite, üretim müdürü). PFMEA zorunlu değildir (3277-3 a).
// proses.pfmea-ap-ayar: S/O/D'den eylem önceliğini (AP) veren ayar tablosunu yazar (3848-2 a; yalnız yönetici, hiçbir role verilmez).
export const PROSES_ISLEMLERI = ['proses.oku', 'proses.nc-yaz', 'proses.pfmea-yaz', 'proses.pfmea-ap-ayar'] as const;
