import type { StatuluKarsilastirmaCevabi } from '#paylasilan/sozlesme/stok.ts';

// Depo ve emir karşılaştırmasının görünüm kuralları (4967 RT-1). Hesap sunucudadır; burada yalnız süzme ve metin vardır.
export type KarsilastirmaSatiri = StatuluKarsilastirmaCevabi['satirlar'][number];

// Farkı bilinmeyen satır gizlenmez: bilinmeyen "fark yok" demek değildir.
export const farkiYok = (s: Pick<KarsilastirmaSatiri, 'fark'>): boolean => s.fark !== null && Number(s.fark) === 0;

// Eksik de fazla da büyüklüğüyle sıralanır.
export const farkBuyuklugu = (s: Pick<KarsilastirmaSatiri, 'fark'>): number | null => (s.fark === null ? null : Math.abs(Number(s.fark)));

export const statuMetni = (s: Pick<KarsilastirmaSatiri, 'statuler' | 'opNo'>): string =>
  (s.statuler.length > 0 ? s.statuler.join(', ') : s.opNo === null ? '—' : `OP ${String(s.opNo)} çıktısı`);

export const NEDEN_METNI: Readonly<Record<NonNullable<KarsilastirmaSatiri['neden']>, string>> = {
  'rotada-yok': 'Adım rotada yok',
  'alt-parca': 'Alt parçalı emir, hesaplanmaz',
  dal: 'Dallı rota, hesaplanmaz',
};
