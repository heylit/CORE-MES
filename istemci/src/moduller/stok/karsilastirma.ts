import type { StatuluKarsilastirmaCevabi } from '#paylasilan/sozlesme/stok.ts';

// Depo ve emir karşılaştırmasının görünüm kuralları (4967 RT-1). Hesap sunucudadır; burada yalnız süzme, sıralama ve metin vardır.
export type KarsilastirmaSatiri = StatuluKarsilastirmaCevabi['satirlar'][number];
export interface KarsilastirmaSiralamasi { alan: string; yon: 'artan' | 'azalan' }

// Farkı bilinmeyen satır gizlenmez: bilinmeyen "fark yok" demek değildir.
export const farkiYok = (s: Pick<KarsilastirmaSatiri, 'fark'>): boolean => s.fark !== null && Number(s.fark) === 0;

const DEGERLER: Readonly<Record<string, (s: KarsilastirmaSatiri) => number | string | null>> = {
  // Eksik de fazla da büyüklüğüyle sıralanır.
  fark: (s) => (s.fark === null ? null : Math.abs(Number(s.fark))),
  sahipsiz: (s) => (s.sahipsiz === null ? null : Number(s.sahipsiz)),
  sonHareket: (s) => s.sonHareket,
};
// Boş değer her yönde sonda kalır; sıralama yoksa sunucunun sırası (ürün, OP) durur.
export function karsilastirmaSirala(satirlar: readonly KarsilastirmaSatiri[], siralama: KarsilastirmaSiralamasi | null): KarsilastirmaSatiri[] {
  const deger = siralama === null ? undefined : DEGERLER[siralama.alan];
  if (siralama === null || deger === undefined) return [...satirlar];
  const yon = siralama.yon === 'artan' ? 1 : -1;
  return satirlar.toSorted((a, b) => {
    const x = deger(a), y = deger(b);
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    return (x < y ? -1 : x > y ? 1 : 0) * yon;
  });
}

export const statuMetni = (s: Pick<KarsilastirmaSatiri, 'statuler' | 'opNo'>): string =>
  (s.statuler.length > 0 ? s.statuler.join(', ') : s.opNo === null ? '—' : `OP ${String(s.opNo)} çıktısı`);

export const NEDEN_METNI: Readonly<Record<NonNullable<KarsilastirmaSatiri['neden']>, string>> = {
  'rotada-yok': 'Adım rotada yok',
  'alt-parca': 'Alt parçalı emir, hesaplanmaz',
  dal: 'Dallı rota, hesaplanmaz',
  'baska-malzeme': 'Emirler farklı malzeme taşıyor',
};
