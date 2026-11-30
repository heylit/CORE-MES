// Arkon ekranı ölçeklenmez (3934 b): sayfa tasarım değişkenleriyle gerçek boyutta çizilir. Dar ya da dik ekran (telefon, dik
// tablet) mobil düzene geçer. Tasarım alanı (1600x900) yalnız operatör önizlemesinin cihaz çerçevesi içindir.
export const TASARIM_GENISLIGI = 1600;
export const TASARIM_YUKSEKLIGI = 900;

export function mobilMi(genislik: number, yukseklik: number): boolean {
  return genislik < 900 || (genislik < 1200 && yukseklik > genislik * 1.05);
}
