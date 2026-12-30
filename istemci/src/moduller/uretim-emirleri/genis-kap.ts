import { useLayoutEffect, useState } from 'react';

// Tablonun sığması ekranın değil kabın enine bağlıdır: 1024'te menü açıkken yer 768'deki kadardır. Ölçülemiyorsa (test) geniş sayılır.
const GENIS_KAP = 860;
export function useGenisKap(esik = GENIS_KAP): [(e: HTMLElement | null) => void, boolean] {
  const [kap, setKap] = useState<HTMLElement | null>(null);
  const [genis, setGenis] = useState(true);
  useLayoutEffect(() => {
    if (kap === null || typeof ResizeObserver === 'undefined') return undefined;
    const olc = () => { setGenis(kap.clientWidth === 0 || kap.clientWidth >= esik); };
    olc();
    const g = new ResizeObserver(olc);
    g.observe(kap);
    return () => { g.disconnect(); };
  }, [kap, esik]);
  return [setKap, genis];
}
