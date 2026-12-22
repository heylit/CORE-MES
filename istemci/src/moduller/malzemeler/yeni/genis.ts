import { useSyncExternalStore } from 'react';

// Listenin yanına ikinci bir alan ancak bu genişlikte sığar; daha darda üstüne açılır.
const GENIS = '(min-width: 1200px)';
const sorgu = () => (typeof window.matchMedia === 'function' ? window.matchMedia(GENIS) : null);
const dinle = (f: () => void) => { const m = sorgu(); m?.addEventListener('change', f); return () => { m?.removeEventListener('change', f); }; };
export function useGenis(): boolean {
  return useSyncExternalStore(dinle, () => sorgu()?.matches ?? false, () => false);
}
