// proses.oku: parça proses dosyasını görür (3290). Halkaların düzenlenmesi sahibi modülün kendi işlemleriyledir.
// proses.nc-yaz: parçanın NC/CAM program kaydını, takım listesini ve aparatını yazar (3800 A; 3923 a ile proses mühendisi de); onaylı yapamaz.
// proses.nc-onayla: doğrulanmış programı onaylar, onaylayan ve zaman saklanır (3923 a; yalnız üretim müdürü, yönetici bayrakla).
// proses.pfmea-yaz: parçanın PFMEA'sını başlatır ve yazar (3848-2 a; proses mühendisi, kalite, üretim müdürü). PFMEA zorunlu değildir (3277-3 a).
// proses.pfmea-ap-ayar: S/O/D'den eylem önceliğini (AP) veren ayar tablosunu yazar (3848-2 a; yalnız yönetici, hiçbir role verilmez).
// proses.on-rota-yaz: ön rotayı (3958) yazar ve onaylar (3958-3 a; proses mühendisi, planlama). Gerçek rotayı yazmaz (3958-2 a).
// proses.sop-yaz: varsayılan SOP'u yazar (3957-3 a; proses mühendisi, kalite). proses.sop-onayla: varsayılan SOP'u onaylar (üretim müdürü).
export const PROSES_ISLEMLERI = [
  'proses.oku', 'proses.nc-yaz', 'proses.nc-onayla', 'proses.pfmea-yaz', 'proses.pfmea-ap-ayar', 'proses.on-rota-yaz', 'proses.sop-yaz', 'proses.sop-onayla',
] as const;
