// 4213 C listesi: stok, kalite ya da lot kaydını bozduğu için hiçbir kipte geçilmeyen terminal engelleri (KURGU C; karar 4: yetkinlik).
// Üçüncü öğe (4271 a listesi): alışma kipi açıkken ne geçtiği; geçiş "Alışma kipinde geçilenler" listesine yazılır.
export const KILITLI_TERMINAL_KURALLARI: readonly (readonly [string, string, string?])[] = [
  ['Malzeme istasyona gelmeden sayım', 'Stok eksiye iner.'],
  ['İlk parça kararı beklerken bitirme', 'Kalite kararı olmadan adet sonraki adıma ve stoğa geçer.'],
  ['Yeniden ilk parça açıkken ikinci sağlam sayım', 'Kalite kararı olmadan adet ilerler.'],
  ['Muayene adımında zorunlu belge eksik', 'Kalite kaydı eksik kalır.', 'Alışma kipinde geçer.'],
  ['Kalite kararı ya da otomatik kontrol adımı', 'Karar Kalite Merkezi\'nindir.'],
  ['Önceki adım bitmeden bitirme', 'Sağlam devri ve son adımın stok girişi bozulur.'],
  ['Birleşme partisi gelmeden bitirme', 'Parti ve lot izi bozulur.'],
  ['Fason adım', 'Gidiş ve dönüş stok kaydıyla ilerler.'],
  ['İstasyonsuz adım', 'İş bir yere yazılamaz.'],
  ['SmartES makinesinde elle sayım', 'Çift sayım olur.'],
  ['Mal kabul adımında kabul yazmadan bitirme', 'Stok girişi yazılmaz.'],
  ['Okutulan refakat kartı yok ya da iptal', 'Lot izi yanlış karta yazılır.'],
  ['Çizim eksik', 'Yanlış revizyonla üretilir.'],
  ['Yayınlanmamış ya da geri çekilmiş paket', 'Terminal yanlış paketle çalışır.'],
  ['Emir beklemede', 'Bilinçli durdurma; emri düzenleyen kaldırır.'],
  ['Duruşta ya da başlamamış işte sayım', 'Süre ve verim kaydı bozulur.', 'Alışma kipinde duruştaki sayım geçer; başlamamış işte durur.'],
  ['İstasyon ya da makine yetkinliği yok', 'Eğitimsiz kişi işe girer.', 'Alışma kipinde geçer.'],
  ['İstasyon kapsamı dışında', 'Yetki sınırı.', 'Alışma kipinde geçer.'],
  ['Makine seçilmeli ya da seçilemez', 'Makine kaydı boş ya da yanlış kalır.', 'Alışma kipinde makine seçmeden başlar; SmartES makinesi olan istasyonda durur.'],
  ['Ortak cihazda kişi kartı', 'Kaydın kimin adına yazıldığı belirsiz kalır.', 'Alışma kipinde geçer.'],
];
