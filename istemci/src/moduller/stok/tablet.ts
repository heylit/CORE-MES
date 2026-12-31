import { useSyncExternalStore } from 'react';

// Dik ve yan tutulan tablet: tablo durur ama yapışık iki sütunun arasına az sütun sığar. Ortam ölçemiyorsa (test) geniş ekran sayılır.
const TABLET = '(min-width: 768px) and (max-width: 1279px)';
const sorgu = (): MediaQueryList | null => (typeof window.matchMedia === 'function' ? window.matchMedia(TABLET) : null);
const dinle = (degisti: () => void): (() => void) => {
  const m = sorgu();
  // Basit test benzetiminde olay dinleyicisi yoktur; ilk ölçüm yeter.
  m?.addEventListener?.('change', degisti);
  return () => { m?.removeEventListener?.('change', degisti); };
};
export const useTablet = (): boolean => useSyncExternalStore(dinle, () => sorgu()?.matches ?? false);
