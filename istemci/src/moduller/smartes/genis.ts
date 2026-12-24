import { useEffect, useState } from 'react';

// Geniş ekranda çok sütunlu tablo kalır (sığmazsa kendi kabında kayar), dar ekranda satır kart olur.
export function useGenis(): boolean {
  const sorgu = typeof window === 'undefined' || typeof window.matchMedia !== 'function' ? null : window.matchMedia('(min-width: 1024px)');
  const [genis, genisYaz] = useState(sorgu?.matches ?? false);
  useEffect(() => {
    if (sorgu === null) return undefined;
    const dinle = () => { genisYaz(sorgu.matches); };
    sorgu.addEventListener('change', dinle);
    return () => { sorgu.removeEventListener('change', dinle); };
  }, [sorgu]);
  return genis;
}
