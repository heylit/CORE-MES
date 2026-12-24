import type { KayitIzi } from '#paylasilan/kayit-izi.ts';

export interface KayitIziHam {
  acanId: number | null;
  acilis: string | null;
  duzenleyenId: number | null;
  duzenleme: string | null;
}

export const kayitIziKisileri = (h: KayitIziHam): number[] => [h.acanId, h.duzenleyenId].filter((k): k is number => k !== null);

// Bazı tablolar son düzenleme alanlarını açılışta da doldurur; aynı kişinin aynı andaki izi düzenleme sayılmaz.
export function kayitIziKur(h: KayitIziHam, adlar: ReadonlyMap<number, string>): KayitIzi {
  const ad = (kisiId: number | null): string | null => (kisiId === null ? null : adlar.get(kisiId) ?? null);
  const acilisin = h.duzenleme === h.acilis && (h.duzenleyenId === null || h.duzenleyenId === h.acanId);
  const duzenlenmedi = h.duzenleme === null && h.duzenleyenId === null;
  return {
    acan: { ad: ad(h.acanId), zaman: h.acilis },
    duzenleyen: duzenlenmedi || acilisin ? null : { ad: ad(h.duzenleyenId), zaman: h.duzenleme },
  };
}
