import { useSyncExternalStore } from 'react';
import type { Komut } from './komut.ts';

// 4931: kaydedilmemiş geçmiş düzeltmesi ve ileri tarihli değişiklik sayfa değişince silinmez; aynı ekrana dönünce kaldığı yerden açılır. Yalnız bellekte durur:
// sekme kapanır ya da yenilenirse silinir, tarayıcı önce sorar.
// Son gün ve "bundan sonra" yalnız geçmiş kipinde okunur.
export interface DuzenTaslagi { kip: 'gecmis' | 'ileri'; komutlar: readonly Komut[]; ilkGun: string; sonGun: string; bundanSonra: boolean }

const taslaklar = new Map<string, DuzenTaslagi>();
const dinleyiciler = new Set<() => void>();
const sor = (e: BeforeUnloadEvent): void => { e.preventDefault(); };
const dinle = (d: () => void) => { dinleyiciler.add(d); return () => { dinleyiciler.delete(d); }; };

export const taslakOku = (anahtar: string): DuzenTaslagi | null => taslaklar.get(anahtar) ?? null;

export function taslakYaz(anahtar: string, deger: DuzenTaslagi | null): void {
  if (deger === null) taslaklar.delete(anahtar); else taslaklar.set(anahtar, deger);
  if ([...taslaklar.values()].some((t) => t.komutlar.length > 0)) window.addEventListener('beforeunload', sor);
  else window.removeEventListener('beforeunload', sor);
  dinleyiciler.forEach((d) => { d(); });
}

export const useTaslak = (anahtar: string): DuzenTaslagi | null => useSyncExternalStore(dinle, () => taslakOku(anahtar));
