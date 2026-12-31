import { useSyncExternalStore } from 'react';

// Menü açıkken Miktar sütunu ancak 1840'ta yapışık İşlem sütununun solunda biter; altında yapışık iki sütunun arasına az sütun sığar. Ortam ölçemiyorsa (test) geniş ekran sayılır.
const DAR_TABLO = '(min-width: 768px) and (max-width: 1839px)';
const sorgu = (): MediaQueryList | null => (typeof window.matchMedia === 'function' ? window.matchMedia(DAR_TABLO) : null);
const dinle = (degisti: () => void): (() => void) => {
  const m = sorgu();
  // Basit test benzetiminde olay dinleyicisi yoktur; ilk ölçüm yeter.
  m?.addEventListener?.('change', degisti);
  return () => { m?.removeEventListener?.('change', degisti); };
};
export const useDarTablo = (): boolean => useSyncExternalStore(dinle, () => sorgu()?.matches ?? false);
