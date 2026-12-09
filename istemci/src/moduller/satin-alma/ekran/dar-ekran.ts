import { useEffect, useState } from 'react';

// Kabuğun dar ekran sınırı (kabuk.css 1023 px). Ortak useTelefon 767'dir; Talepler tablosu 768-1023 arasında da dardır.
const DAR_SORGUSU = '(max-width: 1023px)';

export function useDarEkran(): boolean {
  const [dar, darYaz] = useState(() => typeof window.matchMedia === 'function' && window.matchMedia(DAR_SORGUSU).matches);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined;
    const sorgu = window.matchMedia(DAR_SORGUSU);
    const degisti = () => { darYaz(sorgu.matches); };
    degisti();
    const dinler = typeof (sorgu as Partial<MediaQueryList>).addEventListener === 'function';
    if (dinler) sorgu.addEventListener('change', degisti);
    return () => { if (dinler) sorgu.removeEventListener('change', degisti); };
  }, []);
  return dar;
}

// Dar ekranda: No sütunu çıkar, Talep ilk sütun olur (satır adı ve sabit sütun payı o kadar); sıra geri kalanda aynıdır.
export function darSirala<T extends { anahtar: string }>(sutunlar: T[], dar: boolean): T[] {
  if (!dar) return sutunlar;
  const talep = sutunlar.find((s) => s.anahtar === 'title');
  const gerisi = sutunlar.filter((s) => s.anahtar !== 'no' && s.anahtar !== 'title');
  return talep === undefined ? gerisi : [talep, ...gerisi];
}
