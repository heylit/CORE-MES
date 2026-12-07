// 4213 C listesi, 4273 (karar 07.12): stok, kalite ya da lot kaydını bozduğu için hiçbir etkide geçilmeyen terminal engelleri.
// Ayarlı olanlar (kapsam, yetkinlik, makine seçimi, duruşta sayım, muayene belgesi, kişi kartı) artık satır olarak Başlatırken ya da
// Üretim sırasında bölümündedir; çizim ve yayın kilitli hazırlık maddesi olarak Başlatırken'de durur.
export type KilitliKural = readonly [ad: string, neden: string];
export const KILITLI_URETIM_SIRASINDA: readonly KilitliKural[] = [
  ['İlk parça kararı beklerken bitirme', 'Kalite kararı olmadan adet sonraki adıma ve stoğa geçer.'],
  ['Önceki adım bitmeden bitirme', 'Sağlam devri ve son adımın stok girişi bozulur.'],
];
export const KILITLI_TERMINAL_KURALLARI: readonly KilitliKural[] = [
  ['Malzeme istasyona gelmeden sayım', 'Stok eksiye iner.'],
  ['Yeniden ilk parça açıkken ikinci sağlam sayım', 'Kalite kararı olmadan adet ilerler.'],
  ['Kalite kararı ya da otomatik kontrol adımı', 'Karar Kalite Merkezi\'nindir.'],
  ['Birleşme partisi gelmeden bitirme', 'Parti ve lot izi bozulur.'],
  ['Fason adım', 'Gidiş ve dönüş stok kaydıyla ilerler.'],
  ['İstasyonsuz adım', 'İş bir yere yazılamaz.'],
  ['SmartES makinesinde elle sayım', 'Çift sayım olur.'],
  ['SmartES makinesi olan istasyonda makine seçmeden başlatma', 'Makine kaydı boş kalır.'],
  ['Mal kabul adımında kabul yazmadan bitirme', 'Stok girişi yazılmaz.'],
  ['Okutulan refakat kartı yok ya da iptal', 'Lot izi yanlış karta yazılır.'],
  ['Emir beklemede', 'Bilinçli durdurma; emri düzenleyen kaldırır.'],
  ['Başlamamış işte sayım', 'Süre ve verim kaydı bozulur.'],
];
