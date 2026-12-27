import { useEffect, useState } from 'react';

const GECIKME_MS = 250;
// Yazarken ya da art arda işaretlerken her değişiklikte sunucuya gidilmez.
export function useGecikmeli(d: string): string {
  const [son, setSon] = useState(d);
  useEffect(() => { const z = window.setTimeout(() => setSon(d), GECIKME_MS); return () => window.clearTimeout(z); }, [d]);
  return son;
}
