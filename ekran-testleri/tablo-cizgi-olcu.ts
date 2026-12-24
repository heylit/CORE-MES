import type { Locator } from '@playwright/test';

// Tablo kipindeki tabloda aynı sınırda iki hücrenin de çizgisi varsa çift çizgidir; konumu "satır:sütun yan|üst" olarak döner.
export const ciftCizgiler = (kap: Locator): Promise<string[]> => kap.evaluate((k) => {
  if (k.hasAttribute('data-kip')) return [];
  const tablo = k.querySelector('table');
  if (!tablo) return ['tablo yok'];
  const cizgi = (h: Element | undefined, yan: 'Top' | 'Right' | 'Bottom' | 'Left'): boolean => {
    if (!h) return false;
    const s = getComputedStyle(h);
    return s[`border${yan}Style`] !== 'none' && parseFloat(s[`border${yan}Width`]) > 0 && !/^transparent$|, 0\)$/.test(s[`border${yan}Color`]);
  };
  const satirlar = [...tablo.rows].filter((r) => r.offsetHeight > 0);
  return satirlar.flatMap((r, i) => {
    const hucreler = [...r.cells].filter((h) => h.offsetWidth > 0);
    const onceki = [...(satirlar[i - 1]?.cells ?? [])].filter((h) => h.offsetWidth > 0);
    return hucreler.flatMap((h, j) => [
      ...(cizgi(hucreler[j - 1], 'Right') && cizgi(h, 'Left') ? [`${i}:${j} yan`] : []),
      ...(cizgi(h, 'Top') && onceki.some((o) => cizgi(o, 'Bottom')) ? [`${i}:${j} üst`] : []),
    ]);
  });
});
