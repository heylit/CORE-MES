import { gunYaz } from './ortak.ts';

// Siparişte gelmemiş mal: öneri, sipariş ve talep aynı cümleyi kurar. Termini olmayan alımda tarih yazılmaz.
export interface BekleyenAlim { no: string | null; miktar: number; birim: string; termin: string | null }
export const sayi = (x: number): string => x.toLocaleString('tr-TR', { maximumFractionDigits: 4 });
export const terminGecti = (termin: string | null, bugun: string): boolean => termin !== null && termin !== '' && termin.slice(0, 10) < bugun;
export const bekleniyorMetni = (a: Pick<BekleyenAlim, 'miktar' | 'birim' | 'termin'>, bugun: string): string =>
  `${sayi(a.miktar)} ${a.birim} bekleniyor${terminGecti(a.termin, bugun) ? `, termini ${gunYaz(a.termin)!} tarihinde geçti` : ''}`;

// Aynı siparişin aynı günkü, aynı birimli kalemleri tek sayıda toplanır.
export function bekleyenleriTopla(l: readonly BekleyenAlim[]): BekleyenAlim[] {
  const m = new Map<string, BekleyenAlim>();
  for (const a of l) {
    const anahtar = `${a.no ?? ''}|${a.birim}|${a.termin ?? ''}`;
    m.set(anahtar, { ...a, miktar: Math.round(((m.get(anahtar)?.miktar ?? 0) + a.miktar) * 10_000) / 10_000 });
  }
  return [...m.values()];
}
