export const anahtarlar = {
  ozet: ['takimhane', 'ozet'] as const,
  takimlar: ['takimhane', 'takimlar'] as const,
  kutuphane: ['takimhane', 'kutuphane'] as const,
  rafGozleri: (kart: number, metin: string) => ['takimhane', 'raf-gozleri', kart, metin] as const,
  acikTeslimler: ['takimhane', 'acik-teslimler'] as const,
  gecmis: (kart: number) => ['takimhane', 'gecmis', kart] as const,
  aparat: ['takimhane', 'aparat'] as const,
  emirAparat: (emirId: string) => ['takimhane', 'emir-aparat', emirId] as const,
  hazirlanacaklar: ['takimhane', 'hazirlanacaklar'] as const,
  emirOzetleri: ['takimhane', 'emir-ozetleri'] as const,
  emirListesi: (emirNo: string) => ['takimhane', 'emir', emirNo] as const,
};
