import { useSyncExternalStore } from 'react';
import type { Komut } from './komut.ts';

// 4931: kaydedilmemiş geçmiş düzeltmesi sayfa değişince silinmez; aynı ekrana dönünce kaldığı yerden açılır. Yalnız bellekte durur:
// sekme kapanır ya da yenilenirse silinir, tarayıcı önce sorar.
export interface GecmisTaslagi { komutlar: readonly Komut[]; ilkGun: string; sonGun: string; bundanSonra: boolean }

const taslaklar = new Map<string, GecmisTaslagi>();
const dinleyiciler = new Set<() => void>();
const sor = (e: BeforeUnloadEvent): void => { e.preventDefault(); };
const dinle = (d: () => void) => { dinleyiciler.add(d); return () => { dinleyiciler.delete(d); }; };

export const taslakOku = (anahtar: string): GecmisTaslagi | null => taslaklar.get(anahtar) ?? null;

export function taslakYaz(anahtar: string, deger: GecmisTaslagi | null): void {
  if (deger === null) taslaklar.delete(anahtar); else taslaklar.set(anahtar, deger);
  if ([...taslaklar.values()].some((t) => t.komutlar.length > 0)) window.addEventListener('beforeunload', sor);
  else window.removeEventListener('beforeunload', sor);
  dinleyiciler.forEach((d) => { d(); });
}

export const useGecmisTaslagi = (anahtar: string): GecmisTaslagi | null => useSyncExternalStore(dinle, () => taslakOku(anahtar));
