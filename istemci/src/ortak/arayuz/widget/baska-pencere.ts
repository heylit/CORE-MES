import { useEffect } from 'react';
import { bellekteTut } from '../../veri/tercih-deposu.ts';

// Widget'ı başlangıç penceresi taşırken ayar CORE MES penceresinde değişir: oradaki yazım burada da görünür.
export function useBaskaPencere(anahtar: string): void {
  useEffect(() => {
    const duy = (o: StorageEvent) => { if (o.key === anahtar) bellekteTut(anahtar, o.newValue); };
    window.addEventListener('storage', duy);
    return () => { window.removeEventListener('storage', duy); };
  }, [anahtar]);
}
