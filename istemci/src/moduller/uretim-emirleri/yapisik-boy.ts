import { useCallback, useRef } from 'react';

// Sayfayla kayan tabloda başlık ve yatay çubuk, yapışık şeridin ya da panelin yüksekliği kadar içeride durur ki altında kalmasın.
// Yükseklik içeriğe göre değişir (seçim, not, onay); ölçülüp öğenin üstüne CSS değişkeni olarak yazılır, yapışma CSS'tedir.
export function useYapisikBoy(degisken: `--${string}`): (oge: HTMLElement | null) => void {
  const birak = useRef<(() => void) | null>(null);
  return useCallback((oge: HTMLElement | null) => {
    birak.current?.();
    birak.current = null;
    const ust = oge?.parentElement;
    if (!oge || !ust) return;
    const yaz = () => { ust.style.setProperty(degisken, `${String(oge.offsetHeight)}px`); };
    yaz();
    const izleyen = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(yaz);
    izleyen?.observe(oge);
    birak.current = () => { izleyen?.disconnect(); ust.style.removeProperty(degisken); };
  }, [degisken]);
}
