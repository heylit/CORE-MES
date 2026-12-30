import { useCallback, useRef, useState, type RefObject } from 'react';

// Hareketle değişen, bırakınca okunan durum: hareketin durumu bir sonraki çizimde görünür, bırakma o çizimden önce gelebilir. Çizim ilk
// değeri, olay işleyicisi ref'teki en son yazılanı okur; yoksa iş imlecin bir önceki yerine yazılır.
export function useAnlik<T extends object>(): [T | null, RefObject<T | null>, (y: T | null | ((e: T | null) => T | null)) => void] {
  const [durum, setDurum] = useState<T | null>(null), son = useRef<T | null>(null);
  const yaz = useCallback((y: T | null | ((e: T | null) => T | null)): void => { son.current = typeof y === 'function' ? y(son.current) : y; setDurum(son.current); }, []);
  return [durum, son, yaz];
}
