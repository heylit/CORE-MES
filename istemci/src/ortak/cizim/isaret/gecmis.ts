// Geri al / ileri al: sayfa başına öğe listelerinin anlık görüntüleri. Öğe türünü kullanan verir (düzenleyici öğesi, toplantı işareti).
export interface Gecmis<T> { simdi: T[][]; geri: T[][][]; ileri: T[][][] }

export const gecmisBaslat = <T,>(sayfaSayisi: number): Gecmis<T> => ({ simdi: Array.from({ length: sayfaSayisi }, () => []), geri: [], ileri: [] });

export function degistir<T>(g: Gecmis<T>, sayfa: number, yeni: T[]): Gecmis<T> {
  const simdi = g.simdi.map((l, i) => (i === sayfa ? yeni : l));
  return { simdi, geri: [...g.geri, g.simdi], ileri: [] };
}

export function geriAl<T>(g: Gecmis<T>): Gecmis<T> {
  const onceki = g.geri.at(-1);
  return onceki ? { simdi: onceki, geri: g.geri.slice(0, -1), ileri: [...g.ileri, g.simdi] } : g;
}

export function ileriAl<T>(g: Gecmis<T>): Gecmis<T> {
  const sonraki = g.ileri.at(-1);
  return sonraki ? { simdi: sonraki, geri: [...g.geri, g.simdi], ileri: g.ileri.slice(0, -1) } : g;
}

export const degisiklikVarMi = <T,>(g: Gecmis<T>): boolean => g.simdi.some((l) => l.length > 0);
