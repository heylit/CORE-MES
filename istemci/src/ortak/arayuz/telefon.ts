import { useEffect, useState } from 'react';

// Telefon genişliği (kabuk.css ve pencere.css'in 767 sınırı ile aynı). Ortam ölçemiyorsa (test) geniş ekran sayılır.
export const TELEFON_SORGUSU = '(max-width: 767px)';

// Sıkı üst düzen yalnız burada başlar; altında tablet ve telefon düzeni değişmez (kabuk.css'in 1023 sınırı ile aynı).
const GENIS_SORGUSU = '(min-width: 1024px)';

function useOrtam(metin: string, olculemezse: boolean): boolean {
  const [uyar, uyarYaz] = useState(() => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(metin).matches : olculemezse));
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined;
    const sorgu = window.matchMedia(metin);
    const degisti = () => { uyarYaz(sorgu.matches); };
    degisti();
    // Eski tarayıcılarda ve basit test benzetimlerinde olay dinleyicisi yoktur; ilk ölçüm yeter.
    const dinler = typeof (sorgu as Partial<MediaQueryList>).addEventListener === 'function';
    if (dinler) sorgu.addEventListener('change', degisti);
    return () => { if (dinler) sorgu.removeEventListener('change', degisti); };
  }, [metin]);
  return uyar;
}

export const useTelefon = (): boolean => useOrtam(TELEFON_SORGUSU, false);
export const useGenisEkran = (): boolean => useOrtam(GENIS_SORGUSU, true);
