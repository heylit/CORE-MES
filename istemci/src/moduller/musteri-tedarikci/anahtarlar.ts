// Firma kartı sorguları. Yazma sonrası liste önekiyle geçersiz kılınır; ayrıntı yazma cevabından yerine konur.
export const anahtarlar = {
  hepsi: ['musteri-tedarikci'] as const,
  listeler: ['musteri-tedarikci', 'liste'] as const,
  liste: (sorgu: object) => ['musteri-tedarikci', 'liste', sorgu] as const,
  // 5360: tek sayfanın bütün firmaları; `listeler` önekiyle her yazmadan sonra yeniden okunur.
  firmaListesi: () => ['musteri-tedarikci', 'liste', 'hepsi'] as const,
  ayrinti: (id: number) => ['musteri-tedarikci', 'ayrinti', id] as const,
  // 4466: sınıflandırma; kayıt kartın sürümünü artırır, ayrıntı ve liste de yenilenir.
  siniflandirma: (id: number) => ['musteri-tedarikci', 'siniflandirma', id] as const,
  siniflandirmaSecenekleri: () => ['musteri-tedarikci', 'siniflandirma-secenekleri'] as const,
  karne: (id: number) => ['musteri-tedarikci', 'karne', id] as const,
  // 4324 D3: firmanın teslim performansı özeti; uç tarafa göre (satış ya da satın alma).
  teslimPerformansi: (uc: string, sorgu: object) => ['musteri-tedarikci', 'teslim-performansi', uc, sorgu] as const,
  // Değerlendirme matrisi ve ağırlıkları (2456): elle değerlendirme ve ağırlık değişikliği ikisini de geçersiz kılar.
  degerlendirme: () => ['musteri-tedarikci', 'degerlendirme'] as const,
  agirliklar: () => ['musteri-tedarikci', 'degerlendirme', 'agirliklar'] as const,
  // Logo cari araması (2118): her arama Logo'ya gider; sonuç kısa süre tutulur, yazma sonrası eşleşmeler yeniden okunur.
  logoCari: (q: string) => ['musteri-tedarikci', 'logo-cari', q] as const,
  // Logo geçişi tam listesi ve son toplu işlem (3474-1): toplu işlem ve geri al 'musteri-tedarikci' önekiyle ikisini de yeniler.
  logoCariListe: (sorgu: object) => ['musteri-tedarikci', 'logo-cari-liste', sorgu] as const,
  logoCariSonIslem: () => ['musteri-tedarikci', 'logo-cari-son-islem'] as const,
};
