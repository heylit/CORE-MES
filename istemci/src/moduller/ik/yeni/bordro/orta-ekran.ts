import { useSyncExternalStore } from 'react';

// Tablo telefonda karttır, geniş ekranda bütün sütunlar sığar; arada (dik tablet) sütun azaltılır.
const ORTA = '(min-width: 768px) and (max-width: 1099px)';
const sorgu = () => (typeof window.matchMedia === 'function' ? window.matchMedia(ORTA) : null);

export function useOrtaEkran(): boolean {
  return useSyncExternalStore(
    (degisti) => { const s = sorgu(); s?.addEventListener('change', degisti); return () => { s?.removeEventListener('change', degisti); }; },
    () => sorgu()?.matches ?? false,
  );
}
