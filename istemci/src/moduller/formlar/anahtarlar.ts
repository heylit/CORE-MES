export const anahtarlar = {
  kok: ['formlar'] as const,
  sablonlar: ['formlar', 'sablonlar'] as const,
  sablon: (id: number) => ['formlar', 'sablon', id] as const,
  tasarimListesi: ['formlar', 'tasarim'] as const,
  tasarim: (id: number) => ['formlar', 'tasarim', id] as const,
  roller: ['formlar', 'roller'] as const,
};
