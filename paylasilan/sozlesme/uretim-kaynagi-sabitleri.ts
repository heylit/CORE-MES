// Zod taşımaz: istemci değer olarak ithal eder (eslint ZODSUZ listesi).
// 4248 K: 'ikisi' = Terminal + SmartES (geçiş dönemi), 'yok' = yalnız elle. Elle ayrı işarettir.
export const SMARTES_URETIM_KAYNAKLARI = ['terminal', 'smartes', 'ikisi', 'yok'] as const;
export type SmartesUretimKaynagi = (typeof SMARTES_URETIM_KAYNAKLARI)[number];
// Ekranda kaynak üç işaret kutusudur (Terminal, SmartES, Elle); saklanan değer kaynak + elle. İki yöne de tek çeviri.
export interface KaynakKutulari { terminal: boolean; smartes: boolean; elle: boolean }
export const kaynakKutulari = (kaynak: SmartesUretimKaynagi, elle: boolean): KaynakKutulari => (
  { terminal: kaynak === 'terminal' || kaynak === 'ikisi', smartes: kaynak === 'smartes' || kaynak === 'ikisi', elle });
export const kutulardanKaynak = (k: KaynakKutulari): { kaynak: SmartesUretimKaynagi; elle: boolean } => ({
  kaynak: k.terminal && k.smartes ? 'ikisi' : k.terminal ? 'terminal' : k.smartes ? 'smartes' : 'yok', elle: k.elle,
});
export const kaynakMetni = (kaynak: SmartesUretimKaynagi, elle: boolean): string => {
  const k = kaynakKutulari(kaynak, elle);
  return [k.terminal ? 'Terminal' : null, k.smartes ? 'SmartES' : null, k.elle ? 'Elle' : null].filter((x) => x !== null).join(' + ') || 'Yok';
};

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
