export const anahtarlar = {
  profil: ['profil'] as const,
  saatCihazlari: ['profil', 'saat-cihazlari'] as const,
  oturumlar: ['profil', 'oturumlar'] as const,
  // 4425: belge e-postası hesabı.
  postaHesabi: ['profil', 'posta-hesabi'] as const,
  // Geri Bildirim Merkezi: yazmadan sonra 'merkez' önekiyle hepsi yenilenir.
  merkez: ['profil', 'merkez'] as const,
  gelenler: (sorgu: string) => ['profil', 'merkez', 'liste', sorgu] as const,
  ayrinti: (id: number) => ['profil', 'merkez', 'ayrinti', id] as const,
  secenekler: ['profil', 'merkez', 'secenekler'] as const,
  ozet: ['profil', 'merkez', 'ozet'] as const,
};
