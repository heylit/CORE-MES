// 4761: yazılamayan SmartES sayımının adet yazısı; ekran ve bildirim aynı metni yazar. Yalnız sağlam varsa "281 adet", fire varsa
// türleriyle. Düzeltme sağlamdan düşecek adettir.
export interface YazilamayanAdetler { saglam: number; hatali: number; duzeltme: number }
const sayi = (n: number): string => n.toLocaleString('tr-TR');

export function yazilamayanAdedi(y: YazilamayanAdetler): string {
  if (y.hatali === 0 && y.duzeltme === 0) return `${sayi(y.saglam)} adet`;
  return [
    ...(y.saglam === 0 ? [] : [`${sayi(y.saglam)} sağlam`]), ...(y.hatali === 0 ? [] : [`${sayi(y.hatali)} hatalı`]),
    ...(y.duzeltme === 0 ? [] : [`${sayi(y.duzeltme)} düzeltme`]),
  ].join(', ');
}
