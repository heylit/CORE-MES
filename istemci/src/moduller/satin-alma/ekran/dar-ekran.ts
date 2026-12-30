import { useSyncExternalStore } from 'react';

// Tablette karşılaştırma tablosunun ayrı "Son alış" sütununa yeri yoktur; değer kalemin altında durur, bir tedarikçi daha sığar.
const DAR = '(max-width: 1279px)';
const sorgu = () => (typeof window.matchMedia === 'function' ? window.matchMedia(DAR) : null);
export const useDarTablo = (): boolean => useSyncExternalStore(
  (d) => { const m = sorgu(); m?.addEventListener('change', d); return () => { m?.removeEventListener('change', d); }; },
  () => sorgu()?.matches ?? false,
);
