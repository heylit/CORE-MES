import { useEffect, useRef, useState } from 'react';
import type { ArkonDeposu } from './depo.ts';

// Tembel kipte (store.ts, kart #731) paket belgesindeki dosya baytı yerine `{ $blob, t, n }` işareti gelir. Liste dosyasız gelir;
// açılan paketin dosyaları `useCozulmus` ile baytlanır, öteki paketlerin dosyası bellekte durmaz.

export interface DosyaIsareti { $blob: string; t?: string; n?: number }

export const dosyaIsaretiMi = (x: unknown): x is DosyaIsareti =>
  !!x && typeof x === 'object' && !ArrayBuffer.isView(x) && typeof (x as { $blob?: unknown }).$blob === 'string';

// Baytı gelmiş dosya (işaret değil): görüntüleyici yalnız bunu açar.
export const baytiVar = (x: unknown): x is Uint8Array => x instanceof Uint8Array;

// Dosya boyu: bayt varsa onun, işaretliyse işaretteki, yoksa kayıttaki boy.
export function dosyaBoyu(f: { bytes?: unknown; size?: number }): number {
  if (ArrayBuffer.isView(f.bytes)) return f.bytes.byteLength;
  if (dosyaIsaretiMi(f.bytes) && typeof f.bytes.n === 'number') return f.bytes.n;
  return f.size || 0;
}

// Değer, anahtar değişince bir kez çözülür (dosyalar iner ya da cihazdan okunur); çözülene kadar null döner. Çözülemezse (çevrimdışı ve
// cihazda yok) değer olduğu gibi döner: baytı olmayan dosya görüntüleyicide atlanır.
export function useCozulmus<T>(depo: Pick<ArkonDeposu, 'coz'>, deger: T | null | undefined, anahtar: string): T | null {
  const [cozulen, cozulenYaz] = useState<{ anahtar: string; deger: T } | null>(null);
  useEffect(() => {
    if (deger === null || deger === undefined) return undefined;
    let canli = true;
    depo.coz(deger).then((d) => { if (canli) cozulenYaz({ anahtar, deger: d }); }, () => { if (canli) cozulenYaz({ anahtar, deger }); });
    return () => { canli = false; };
    // Yalnız anahtar değişince: aynı paketteki başka alan değişikliği dosyaları yeniden çözdürmez.
  }, [depo, anahtar]);
  return cozulen && cozulen.anahtar === anahtar && deger !== null && deger !== undefined ? cozulen.deger : null;
}

// 4214: paket listesi hazır çizim verisi (`derived`) olmadan gelir. Açılan paketin hazır verisi tek belge okumasıyla alınır; okunana kadar
// null döner, görüntüleyici modeli kendisi işlemeye başlamaz. Pakette zaten varsa (yayından hemen sonra) okunmaz. Okunamazsa (çevrimdışı,
// silinmiş) hazır veri yok sayılır ve görüntüleyici dosyadan üretir. Anahtar, değer değişince çözümün yenilenmesi içindir.
export interface HazirVeri { anahtar: string; derived: Record<string, unknown> | null }
const hazirVeriOku = (b: unknown): Record<string, unknown> | null => {
  const d = b && typeof b === 'object' ? (b as { derived?: unknown }).derived : null;
  return d && typeof d === 'object' && !Array.isArray(d) ? d as Record<string, unknown> : null;
};
export function useHazirVeri(
  depo: Pick<ArkonDeposu, 'DB'>, pkg: { id: string; version?: number | undefined; derived?: unknown } | null | undefined,
  // Tek okuma paketin sunucudaki hâlini de getirir; ekran elindeki listenin eskiyip eskimediğini buradan anlar.
  okununca?: (belge: unknown) => void,
): HazirVeri | null {
  const okununcaRef = useRef(okununca);
  okununcaRef.current = okununca;
  const elde = pkg ? hazirVeriOku(pkg) : null;
  const anahtar = pkg ? pkg.id + ':' + String(pkg.version ?? 0) : '';
  const [okunan, okunanYaz] = useState<{ anahtar: string; derived: Record<string, unknown> | null } | null>(null);
  const okunacak = pkg && elde === null ? pkg.id : null;
  useEffect(() => {
    if (okunacak === null) return undefined;
    let canli = true;
    depo.DB.get('pkgs', okunacak).then(
      (b) => { if (canli) { okunanYaz({ anahtar, derived: hazirVeriOku(b) }); okununcaRef.current?.(b); } },
      () => { if (canli) okunanYaz({ anahtar, derived: null }); },
    );
    return () => { canli = false; };
  }, [depo, anahtar, okunacak]);
  if (!pkg) return null;
  if (elde !== null) return { anahtar: 'p:' + Object.keys(elde).join(','), derived: elde };
  return okunan && okunan.anahtar === anahtar ? { anahtar: 'o:' + Object.keys(okunan.derived ?? {}).join(','), derived: okunan.derived } : null;
}

// ADR 0032: sunucunun hazırladığı PDF sayfa görüntüsü. Dosyanın blob özeti baytlardan bir kez hesaplanır; görüntü yoksa (henüz
// hazırlanmadı, imza tutmadı, yetki ya da ağ yok) null döner ve görüntüleyici sayfayı bu cihazda çizer.
const BLOB_OZETLERI = new WeakMap<Uint8Array, Promise<string>>();
// 3893: bundan küçük dosya belgenin içinde gider (store.ts BLOB_MIN), sunucuda dosya olarak yoktur; görüntüsü de hazırlanmaz, sorulmaz.
export const ICINDE_GIDEN_DOSYA_SINIRI = 16384;
export async function hazirPdfGoruntusu(
  depo: Pick<ArkonDeposu, 'sha256' | 'status'>, oku: (yol: string) => Promise<Uint8Array>, pdf: Uint8Array, sayfa: number, imza: string,
): Promise<Blob | null> {
  if (depo.status().mode !== 'server' || pdf.length < ICINDE_GIDEN_DOSYA_SINIRI) return null;
  let ozet = BLOB_OZETLERI.get(pdf);
  if (ozet === undefined) { ozet = depo.sha256(pdf); BLOB_OZETLERI.set(pdf, ozet); }
  try {
    const sorgu = new URLSearchParams({ sayfa: String(sayfa), imza });
    const u = await oku(`/arkon/dosyalar/${await ozet}/goruntu?${sorgu.toString()}`);
    return u.length > 0 ? new Blob([u as Uint8Array<ArrayBuffer>], { type: 'image/png' }) : null;
  } catch {
    return null;
  }
}
