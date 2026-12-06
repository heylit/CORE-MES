// Tasarım değişkeninin piksel karşılığı. Yazı değişkenleri rem'dir (4234: tarayıcının yazı boyu ayarını izlesin diye);
// tuval ve grafik kitaplıkları sayıyı piksel ister. Değişken yoksa ya da sayı değilse yedek döner.
export function pikselOku(stil: CSSStyleDeclaration, ad: string, yedek: number): number {
  const deger = stil.getPropertyValue(ad).trim();
  const sayi = Number.parseFloat(deger);
  if (!Number.isFinite(sayi)) return yedek;
  if (!deger.endsWith('rem')) return sayi;
  const kok = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
  return sayi * (Number.isFinite(kok) && kok > 0 ? kok : 16);
}
