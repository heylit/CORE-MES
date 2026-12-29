import { useEffect, useLayoutEffect, type RefObject } from 'react';

// Liste pencerenin kalanını doldurur; bu boydan aşağı inmez (alçak pencerede sayfa kayar).
const EN_AZ_BOY = 320;
const ALT_PAY = 12;
// Sayfa listenin başını geçmişse boy yine en çok pencere kadardır.
export const kalanBoyYaz = (el: HTMLElement | null): void => {
  el?.style.setProperty('--ps-kalan', `${String(Math.max(EN_AZ_BOY, Math.floor(window.innerHeight - Math.max(0, el.getBoundingClientRect().top) - ALT_PAY)))}px`);
};

// Üstteki bir bant kapanınca, açılınca ya da sarınca pencere değişmez ama liste yer değiştirir: listenin üstünde duran her şeyin boyu
// ve eklenip kalkması izlenir. Listenin kendisi izlenmez; boyunu burada yazdığımız için kendini tetiklerdi.
export function useKalanBoy(kok: RefObject<HTMLElement>, acik: boolean): void {
  useLayoutEffect(() => { if (acik) kalanBoyYaz(kok.current); });
  useEffect(() => {
    const el = kok.current;
    if (!acik || !el) return undefined;
    const olc = (): void => { kalanBoyYaz(el); };
    window.addEventListener('resize', olc);
    const boy = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(olc);
    const ustundekiler = (): void => {
      boy?.disconnect();
      for (let a: Element | null = el; a && a !== document.body; a = a.parentElement) for (let k = a.previousElementSibling; k; k = k.previousElementSibling) boy?.observe(k);
      olc();
    };
    const yapi = new MutationObserver(ustundekiler);
    for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) yapi.observe(a, { childList: true });
    ustundekiler();
    return () => { window.removeEventListener('resize', olc); boy?.disconnect(); yapi.disconnect(); };
  }, [kok, acik]);
}
