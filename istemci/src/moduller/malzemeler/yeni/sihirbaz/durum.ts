import { useCallback, useMemo, useRef, useState } from 'react';
import type { Taslak } from '../kurallar/index.ts';
import { sihirbazTaslagi, type SihirbazTaslagi } from './turler.ts';

// Taslak, prototipin `D` nesnesidir; jsonb biçimi sözleşmedir (alan adı değişmez). Ekran yerinde değiştirmez:
// her değişiklik kopya üzerinde yapılır ve yeni nesne yazılır. Ekran taslağı sihirbaz bakışıyla (`SihirbazTaslagi`) okur; çekirdekten
// gelen taslak `yenisiniKur` ile girer.
export type { SihirbazTaslagi, Taslak };
export type Degistirici = (d: SihirbazTaslagi) => void;

export function kopyala<T>(o: T): T {
  return structuredClone(o);
}

// Aile değişince taslak yeniden kurulur; aileden bağımsız ticari alanlar korunur. ERP kodu kartı Logo'daki kayda bağlar;
// düşerse kayıtla birlikte silinir. Kayıtlı kartın stok birimi de kalır (5430): aile ya da form varsayılanı kg'lı kartı adede çeviremez.
export function aileDegisinceTicari(eski: Taslak['com'], bos: Taslak['com'], kayitli: boolean): Taslak['com'] {
  const com: Taslak['com'] = { ...bos, ted: eski.ted, tedId: eski.tedId, not: eski.not };
  if (eski.eskiKod !== undefined) com.eskiKod = eski.eskiKod;
  if (kayitli) com.birim = eski.birim;
  return com;
}

// Tedarik tipi de aileden bağımsızdır; ticari alanlarla birlikte korunur.
export function aileDegisinceGenel(eski: Taslak['g'], bos: Taslak['g']): Taslak['g'] {
  return eski.tedarik ? { ...bos, tedarik: eski.tedarik } : bos;
}

// Prototipte `setPath`: nokta yolundaki ara nesneler yoksa kurulur.
export function yolaYaz(d: Taslak, yol: string, deger: unknown): void {
  const parcalar = yol.split('.');
  let o = d as unknown as Record<string, unknown>;
  for (const p of parcalar.slice(0, -1)) {
    const ic = o[p];
    if (ic === null || typeof ic !== 'object') o[p] = {};
    o = o[p] as Record<string, unknown>;
  }
  const son = parcalar[parcalar.length - 1];
  if (son !== undefined) o[son] = deger;
}

export function yoldanOku(d: Taslak, yol: string): unknown {
  let o: unknown = d;
  for (const p of yol.split('.')) {
    if (o === null || typeof o !== 'object') return undefined;
    o = (o as Record<string, unknown>)[p];
  }
  return o;
}

export interface SihirbazDurumu {
  taslak: SihirbazTaslagi;
  adim: number;
  degistir: (fn: Degistirici) => void;
  yenisiniKur: (d: Taslak, adim?: number) => void;
  adimaGec: (i: number) => void;
}

// Taslak ve adım birlikte tutulur; yarım taslak (K4 a) her değişiklikte kaydedilir.
export function useSihirbazDurumu(ilk: () => { taslak: Taslak; adim: number }, kaydet: (t: Taslak, adim: number) => void): SihirbazDurumu {
  const [durum, durumYaz] = useState(() => { const o = ilk(); return { taslak: sihirbazTaslagi(o.taslak), adim: o.adim }; });
  const kaydetRef = useRef(kaydet);
  kaydetRef.current = kaydet;

  const degistir = useCallback((fn: Degistirici) => {
    durumYaz((o) => {
      const t = kopyala(o.taslak);
      fn(t);
      kaydetRef.current(t, o.adim);
      return { ...o, taslak: t };
    });
  }, []);
  const yenisiniKur = useCallback((t: Taslak, adim?: number) => {
    durumYaz((o) => {
      const a = adim ?? o.adim;
      kaydetRef.current(t, a);
      return { taslak: sihirbazTaslagi(t), adim: a };
    });
  }, []);
  const adimaGec = useCallback((i: number) => {
    durumYaz((o) => {
      kaydetRef.current(o.taslak, i);
      return { ...o, adim: i };
    });
  }, []);

  return useMemo(() => ({ taslak: durum.taslak, adim: durum.adim, degistir, yenisiniKur, adimaGec }), [durum, degistir, yenisiniKur, adimaGec]);
}

// Yeni revizyon kartı (3438 a): kaydedilince ana kartın altına revizyon olarak bağlanır; etiket kartın çizim revizyonu (g.rev) alanıdır.
// Yalnız taslakta yaşar ve kayıttan önce silinir.
export interface AltBag { anaKimlik: string; anaKod: string }
export const ALT_BAG = '_altBag';
export function altBag(d: Taslak): AltBag | null {
  const k = d[ALT_BAG];
  if (k === null || typeof k !== 'object') return null;
  const { anaKimlik, anaKod } = k as Partial<AltBag>;
  return typeof anaKimlik === 'string' && typeof anaKod === 'string' ? { anaKimlik, anaKod } : null;
}

// Reçete ve rotası alınacak ürün (306 a): yalnız taslakta yaşar ve kayıttan önce silinir; kopya isteği kayıttan sonra Rota'ya gider.
export interface ReceteKaynagi { no: number; ad: string }
export const RECETE_KAYNAGI = '_receteKaynagi';
export function receteKaynagi(d: Taslak): ReceteKaynagi | null {
  const k = d[RECETE_KAYNAGI];
  if (k === null || typeof k !== 'object') return null;
  const { no, ad } = k as Partial<ReceteKaynagi>;
  return typeof no === 'number' && typeof ad === 'string' ? { no, ad } : null;
}
