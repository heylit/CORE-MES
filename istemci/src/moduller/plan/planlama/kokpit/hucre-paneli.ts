import { useCallback, useEffect, useRef, useState } from 'react';
import { ODAK_PAYI } from './Tahta.tsx';

export function useHucrePaneli() {
  // Dilim 3c (G): açık doluluk hücresi (tezgâh, gün başı); kapanınca odak açan hücreye döner.
  const [hucre, setHucre] = useState<{ tezgah: string; a: number } | null>(null);
  const hucreAcan = useRef<HTMLElement | null>(null);
  const hucreAc = useCallback((tezgah: string, a: number, el: HTMLElement) => {
    hucreAcan.current = el;
    setHucre((h) => (h && h.tezgah === tezgah && h.a === a ? null : { tezgah, a }));
  }, []);
  const hucreKapat = useCallback(() => {
    const h = hucre;
    setHucre(null);
    const el = hucreAcan.current;
    requestAnimationFrame(() => {
      const hedef = el?.isConnected ? el : h ? document.querySelector<HTMLElement>(`[data-hucre^="${h.tezgah}|"][aria-expanded]`) : null;
      hedef?.focus();
    });
  }, [hucre]);
  // Panel tahtayı daraltır: açan hücre görünür kalsın.
  useEffect(() => {
    const el = hucreAcan.current;
    const k = el?.closest<HTMLElement>('.tc-pyq-tahta');
    if (!hucre || !el || !k) return;
    // Yalnız yatay: dar ekranda panel altta açılır ve odak ondadır; sayfa dikeyde kaymaz.
    requestAnimationFrame(() => {
      const r = el.getBoundingClientRect(), kr = k.getBoundingClientRect(), ad = k.querySelector<HTMLElement>('.tc-pyq-bas')?.getBoundingClientRect().right ?? kr.left;
      // Test 3c G1: genişte panel tahtanın sağ kenarını örter; hücre panelin solunda kalsın.
      const pr = document.getElementById('tc-pyq-hpanel')?.getBoundingClientRect();
      const sag = pr && pr.left > ad && pr.left < kr.right && pr.top < kr.bottom ? pr.left - ODAK_PAYI : kr.right;
      if (r.right > sag) k.scrollLeft += r.right - sag + ODAK_PAYI; else if (r.left < ad) k.scrollLeft -= ad - r.left + ODAK_PAYI;
    });
  }, [hucre]);
  return { hucre, hucreAc, hucreKapat };
}
