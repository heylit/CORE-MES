import { useLayoutEffect, useRef } from 'react';

// Sıra değişince kartlar eski yerinden yenisine kayar (FLIP): yeni yer ölçülür, kart eski yerine çekilir, sonra hareket süresiyle bırakılır.
// Yerler tahtaya göre tutulur; tahtanın ve sütunun kaydırması kayma sayılmaz; düzen (karşılaştırma, süzgeç) değişince yalnız yerler yenilenir.
export function useKayma(duzen: string) {
  const kok = useRef<HTMLDivElement>(null);
  const once = useRef<{ duzen: string; yer: Map<string, { x: number; y: number }> } | null>(null);
  useLayoutEffect(() => {
    const k = kok.current;
    if (!k) return undefined;
    const kr = k.getBoundingClientRect();
    const ogeler = [...k.querySelectorAll<HTMLElement>('[data-kayma]')];
    const yer = new Map(ogeler.map((el) => {
      const r = el.getBoundingClientRect();
      return [el.dataset.kayma ?? '', { x: r.left - kr.left + k.scrollLeft, y: r.top - kr.top + k.scrollTop + (el.closest('[data-kaydirma]')?.scrollTop ?? 0) }] as const;
    }));
    const o = once.current;
    once.current = { duzen, yer };
    if (!o || o.duzen !== duzen) return undefined;
    const kayanlar = ogeler.filter((el) => {
      const a = o.yer.get(el.dataset.kayma ?? ''), b = yer.get(el.dataset.kayma ?? '');
      if (!a || !b || (a.x === b.x && a.y === b.y)) return false;
      el.style.setProperty('--kayma-x', `${a.x - b.x}px`);
      el.style.setProperty('--kayma-y', `${a.y - b.y}px`);
      el.setAttribute('data-kayiyor', '');
      return true;
    });
    if (!kayanlar.length) return undefined;
    void k.offsetHeight;
    const birak = () => { for (const el of kayanlar) el.removeAttribute('data-kayiyor'); };
    const a = requestAnimationFrame(birak);
    return () => { cancelAnimationFrame(a); birak(); };
  });
  return kok;
}
