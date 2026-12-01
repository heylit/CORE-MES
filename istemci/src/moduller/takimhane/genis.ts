import { useSyncExternalStore } from 'react';

// Masaüstünde ayrıntı listenin sağında yerinde durur; daha darda yan pencerede açılır (4073, 4090).
const GENIS = '(min-width: 1024px)';
export function useGenis(): boolean {
  return useSyncExternalStore(
    (d) => { const m = typeof window.matchMedia === 'function' ? window.matchMedia(GENIS) : null; m?.addEventListener('change', d); return () => { m?.removeEventListener('change', d); }; },
    () => typeof window.matchMedia === 'function' && window.matchMedia(GENIS).matches,
    () => false,
  );
}
