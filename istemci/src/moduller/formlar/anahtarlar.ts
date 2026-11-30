export const anahtarlar = {
  kok: ['formlar'] as const,
  sablonlar: ['formlar', 'sablonlar'] as const,
  sablon: (id: number) => ['formlar', 'sablon', id] as const,
  tasarimListesi: ['formlar', 'tasarim'] as const,
  tasarim: (id: number) => ['formlar', 'tasarim', id] as const,
  roller: ['formlar', 'roller'] as const,
  kayitlar: (sablonId: number | null, durum: string | null) => ['formlar', 'kayitlar', sablonId, durum] as const,
  kayitlarKoku: ['formlar', 'kayitlar'] as const,
  baglamKayitlari: (tur: string, id: number) => ['formlar', 'kayitlar', 'baglam', tur, id] as const,
  kayit: (id: number) => ['formlar', 'kayit', id] as const,
};
