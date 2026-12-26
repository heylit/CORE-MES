import { useSyncExternalStore } from 'react';

// 1280'e sığmayan liste karta dönmesin: geniş ekranda tablo kalır, yana kayar. Tablet ve telefonda kart kalır ki
// satırdaki düğmelere kaydırmadan ulaşılsın. Ortam ölçemiyorsa (test) geniş sayılır.
const GENIS = '(min-width: 1024px)';
const sorgu = (): MediaQueryList | null => (typeof window.matchMedia === 'function' ? window.matchMedia(GENIS) : null);
const dinle = (degisti: () => void): (() => void) => {
  const m = sorgu();
  m?.addEventListener('change', degisti);
  return () => { m?.removeEventListener('change', degisti); };
};
export const useListeKipi = (): 'uyarlanir' | 'kaydir' => (useSyncExternalStore(dinle, () => sorgu()?.matches ?? true) ? 'kaydir' : 'uyarlanir');
