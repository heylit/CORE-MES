import type { KokpitModeli } from './kurallar.ts';
import type { Hareket } from './yazma-sirasi.ts';

// 5518: taşıma hesaplanınca şeritte yazan sonuç. Önceki ve sonraki modelden okunur; okunamayan saat yazılmaz.
type Model = Pick<KokpitModeli, 'isler' | 'emirler'>;
export interface GecEmir { no: string; once: number | null; sonra: number }
export interface TasimaSonucu { isler: { isId: string; S: number; tezgah: string }[]; degisen: number; gecler: GecEmir[] }
// Dakikanın altındaki fark saat değişmesi sayılmaz.
const E = 1 / 60;

export function tasinanIsler(h: readonly Hareket[]): string[] {
  return [...new Set(h.flatMap(({ komut: k }) => (k.tur === 'tasi' || k.tur === 'istasyon-sira' ? [k.isId] : [])))];
}
export function tasimaSonucu(once: Model, sonra: Model, h: readonly Hareket[]): TasimaSonucu {
  const tasinan = new Set(tasinanIsler(h)), emirleri = new Set(h.flatMap((x) => x.emirler ?? []));
  const isler = [...tasinan].flatMap((id) => { const x = sonra.isler[id]; return x && Number.isFinite(x.S) ? [{ isId: id, S: x.S, tezgah: x.m }] : []; });
  const degisen = Object.values(sonra.isler).filter((x) => {
    const y = once.isler[x.id];
    return !tasinan.has(x.id) && !emirleri.has(x.job) && y !== undefined && (y.m !== x.m || Math.abs(y.S - x.S) > E || Math.abs(y.C - x.C) > E);
  }).length;
  const eski = new Map(once.emirler.map((e) => [e.id, e.gecikme]));
  const gecler = sonra.emirler.flatMap((e): GecEmir[] => {
    const o = Math.max(0, eski.get(e.id) ?? 0);
    return e.gecikme !== null && e.gecikme > E && e.gecikme > o + E ? [{ no: e.no, once: o > E ? o : null, sonra: e.gecikme }] : [];
  }).sort((a, b) => b.sonra - a.sonra);
  return { isler, degisen, gecler };
}
