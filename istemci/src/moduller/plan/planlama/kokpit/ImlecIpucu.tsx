import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { parmakta } from './dokunma.ts';

const PAY = 16;
let son: { x: number; y: number } | null = null;
const izle = (ev: globalThis.DragEvent): void => { son = { x: ev.clientX, y: ev.clientY }; };

// Kutu, onu doğuran dragover'dan sonra çizilir; imleç durursa yeni olay geç gelir. Tahta açıkken son yer tutulur ki kutu hemen yerinde çıksın.
export function useImlecIzi(): void {
  useEffect(() => {
    document.addEventListener('dragover', izle, true);
    return () => { document.removeEventListener('dragover', izle, true); son = null; };
  }, []);
}

// Sürüklerken ne olacağını imlecin yanında yazar: göz bırakılan yerden ayrılmaz, liste ve tahta yer açmak için kaymaz.
// Yer, tarayıcının sürükleme sırasında gönderdiği dragover'dan okunur (pointermove o sırada gelmez).
export function ImlecIpucu({ olmaz = false, children }: { olmaz?: boolean; children: ReactNode }) {
  const kutu = useRef<HTMLParagraphElement>(null);
  const yerlestir = (x: number, y: number): void => {
    const el = kutu.current;
    if (!el) return;
    // Kenarda imlecin öteki yanına geçer; pencereden taşmaz.
    const sol = x + PAY + el.offsetWidth > window.innerWidth ? x - PAY - el.offsetWidth : x + PAY;
    // Parmağın altında kalan kutu okunmaz: dokunmada üstünde durur.
    const ust = (parmakta() && y > PAY * 2 + el.offsetHeight) || y + PAY + el.offsetHeight > window.innerHeight ? y - PAY * (parmakta() ? 2 : 1) - el.offsetHeight : y + PAY;
    el.style.setProperty('--imlec-x', `${String(Math.max(0, sol))}px`);
    el.style.setProperty('--imlec-y', `${String(Math.max(0, ust))}px`);
    el.setAttribute('data-yerinde', '');
  };
  // Yazı değişince kutunun boyu da değişir; her çizimde yeniden yerleşir.
  useLayoutEffect(() => { if (son) yerlestir(son.x, son.y); });
  useEffect(() => {
    const tasi = (ev: globalThis.DragEvent): void => { yerlestir(ev.clientX, ev.clientY); };
    document.addEventListener('dragover', tasi, true);
    return () => { document.removeEventListener('dragover', tasi, true); };
  }, []);
  return createPortal(<p ref={kutu} className="tc-pyq-imlec-ipucu" data-olmaz={olmaz ? '' : undefined} role="status">{children}</p>, document.body);
}
