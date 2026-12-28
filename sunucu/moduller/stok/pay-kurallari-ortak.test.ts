import type { Pay, PayAilesi, PayDevri, PayYeri } from './pay-kurallar.ts';

// 5247 kural testlerinin ortak yazımı: "A 1:5 -:2" A yerinde 1 numaralı işin 5, sahipsiz 2 parçası.
// İşler: 1 ana; 11, 12, 13 onun kolları; 111, 11'in kolu; 2 ve 3 başka işler. "k" kapalı, "b" ana işe katılmış demektir.
export type Is = { ust?: number; k?: number; b?: number; hatali?: number };
const ISLER: Record<number, Is> = { 1: {}, 11: { ust: 1 }, 12: { ust: 1 }, 13: { ust: 1 }, 111: { ust: 11 }, 2: {}, 3: {}, 21: { ust: 2 } };
export function aile(degisen: Record<number, Is> = {}): PayAilesi {
  const isi = (e: number): Is => ({ ...ISLER[e], ...degisen[e] });
  const cik = (e: number, adim: (x: Is) => number | undefined): number => { let x = e; for (let y = adim(isi(x)); y !== undefined; y = adim(isi(x))) x = y; return x; };
  return {
    ana: (e) => cik(e, (x) => x.b), kok: (e) => cik(e, (x) => x.ust), kapali: (e) => isi(e).k !== undefined, kapanis: (e) => isi(e).k ?? 0, ayrildigi: (e, o) => isi(e).hatali === o,
    ustluk: (e, u) => { let d = 0; for (let x: number | undefined = isi(e).ust; x !== undefined; x = isi(x).ust) { d += 1; if (x === u) return d; } return null; },
  };
}
export const yer = (kod: string): PayYeri => ({ konumId: kod.charCodeAt(0) - 64, partiId: kod.includes('l') ? 7 : null, statuId: kod.includes('"') ? 20 : 10, kaliteDurumu: kod.includes('s') ? 'sartli' : kod.includes('r') ? 'red' : 'serbest' });
export const kodu = (y: PayYeri): string => `${String.fromCharCode(64 + y.konumId)}${y.partiId === null ? '' : 'l'}${y.statuId === 20 ? '"' : ''}${y.kaliteDurumu === 'sartli' ? 's' : y.kaliteDurumu === 'red' ? 'r' : ''}`;
export const oku = (metin: string): Pay[] => metin.split(',').map((x) => x.trim()).filter(Boolean).flatMap((satir) => {
  const [y, ...paylar] = satir.split(' ');
  return paylar.map((p) => { const [e, m] = p.split(':'); return { ...yer(y!), emirId: e === '-' ? null : Number(e), miktar: BigInt(Math.round(Number(m) * 1000)) }; });
});
export function topla(paylar: readonly Pay[], devirler: readonly PayDevri[]): string {
  const t = new Map<string, Map<number, bigint>>();
  const ekle = (y: PayYeri, e: number | null, m: bigint): void => { const k = kodu(y), s = t.get(k) ?? new Map<number, bigint>(); t.set(k, s.set(e ?? 0, (s.get(e ?? 0) ?? 0n) + m)); };
  for (const p of paylar) ekle(p, p.emirId, p.miktar);
  for (const d of devirler) { ekle(d.yer, d.eski, -d.miktar); ekle(d.yer, d.yeni, d.miktar); }
  return [...t].sort(([a], [b]) => (a < b ? -1 : 1)).flatMap(([k, s]) => {
    const l = [...s].filter(([, m]) => m !== 0n).sort(([a], [b]) => a - b).map(([e, m]) => `${e === 0 ? '-' : String(e)}:${String(Number(m) / 1000)}`);
    return l.length === 0 ? [] : [[k, ...l].join(' ')];
  }).join(', ');
}
