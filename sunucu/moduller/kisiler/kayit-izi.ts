import type { KayitIzi, KayitOnayi } from '#paylasilan/kayit-izi.ts';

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

export interface KayitOnayiHam {
  kisiId: number | null;
  zaman: string | null;
  vekaletId?: number | null;
  ne?: string | null;
}

// Yeniden eskiye; aynı anın onaylarında verilen dizide sonraki öndedir (dizi yazılış sırasındadır). Kişisi ya da adı bilinmeyen onay düşer.
export function kayitOnaylariKur(
  ham: readonly KayitOnayiHam[], adlar: ReadonlyMap<number, string>, vekaletler: ReadonlyMap<number, { verenAdi: string }>,
): KayitOnayi[] {
  const an = (h: KayitOnayiHam): number => (h.zaman === null ? 0 : Date.parse(h.zaman));
  return ham.map((h, sira) => ({ h, sira })).sort((a, z) => an(z.h) - an(a.h) || z.sira - a.sira).flatMap(({ h }) => {
    const ad = h.kisiId === null ? undefined : adlar.get(h.kisiId);
    return ad === undefined ? [] : [{ ad, zaman: h.zaman, vekaleten: h.vekaletId == null ? null : vekaletler.get(h.vekaletId)?.verenAdi ?? null, ne: h.ne ?? null }];
  });
}
