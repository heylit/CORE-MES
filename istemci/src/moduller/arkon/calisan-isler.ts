import type { IslerimCevabi } from '#paylasilan/sozlesme/arkon.ts';

type Satir = IslerimCevabi['isler'][number];
export interface CalisanIs extends Satir { makineler: string[] }

export const isAnahtari = (s: Satir): string => `${String(s.emirId)}:${String(s.isEmriId)}:${s.istasyon}`;
export const yeri = (i: CalisanIs): string => (i.makineler.length > 0 ? i.makineler.join(', ') : i.istasyon);

// Sunucu makine başına satır verir; sayaç operasyonundur. İki makinede çalışan iş tek satır olur, adedi iki kez okunmaz.
export function isleriBirlestir(isler: readonly Satir[]): CalisanIs[] {
  const sonuc = new Map<string, CalisanIs>();
  for (const s of isler) {
    const anahtar = isAnahtari(s);
    const onceki = sonuc.get(anahtar);
    if (onceki === undefined) sonuc.set(anahtar, { ...s, makineler: s.mc === null ? [] : [s.mc] });
    else if (s.mc !== null) onceki.makineler.push(s.mc);
  }
  return [...sonuc.values()];
}

const adet = (n: number | null | undefined): string => (n === null || n === undefined ? '—' : n.toLocaleString('tr-TR'));
export const sayac = (i: CalisanIs): string => `${adet(i.yapilan)} / ${adet(i.hedef)}`;
