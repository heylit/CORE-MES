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
