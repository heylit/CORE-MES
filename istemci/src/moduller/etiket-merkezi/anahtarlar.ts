export const anahtarlar = {
  sablonlar: ['etiket-merkezi', 'sablonlar'] as const,
  yazicilar: ['etiket-merkezi', 'yazicilar'] as const,
  baskilar: ['etiket-merkezi', 'baskilar'] as const,
  etiketler: ['etiket-merkezi', 'etiketler'] as const,
  bekleyenler: ['etiket-merkezi', 'bekleyenler'] as const,
  secim: ['etiket-merkezi', 'secim'] as const,
  bul: ['etiket-merkezi', 'bul'] as const,
  ciktilar: ['etiket-merkezi', 'cikti'] as const,
  cikti: (anahtar: string, sorgu: string) => ['etiket-merkezi', 'cikti', anahtar, sorgu] as const,
};
