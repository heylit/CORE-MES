import type { Is } from './tipler.ts';

// İş listesi makineye göre okunur: çalışanlar üstte, sonra istasyonun makineleri, sonra makinesi belli olmayanlar. Grup içi sıra plan sırasıdır.
export interface GrupMakinesi { id: string; ad?: string | undefined }
// Süzgeç null: bütün makineler. Süzgeç yalnız görünümü daraltır; sakladığı iş sayısı her zaman söylenir.
export interface MakineGorunumu { makineler: readonly GrupMakinesi[]; suzgec: string | null; suzgecYaz: (makine: string | null) => void }

export const CALISAN_GRUBU = 'calisan';
export const BELIRSIZ_GRUBU = 'belirsiz';
export const BITEN_GRUBU = 'biten';
const makineGrubu = (id: string): string => `makine:${id}`;

// Tek makineli ya da makinesiz istasyonda başlık ve süzgeç bilgi taşımaz.
export const makineyeGoreMi = (g: MakineGorunumu | null | undefined): g is MakineGorunumu => !!g && g.makineler.length >= 2;

export function isGrubu(is: Pick<Is, 'state'>, makine: string | null): string {
  if (is.state === 'done') return BITEN_GRUBU;
  if (is.state === 'running') return CALISAN_GRUBU;
  return makine ? makineGrubu(makine) : BELIRSIZ_GRUBU;
}

export function grupBasligi(grup: string, makineler: readonly GrupMakinesi[]): string {
  if (grup === CALISAN_GRUBU) return 'Çalışan işler';
  if (grup === BELIRSIZ_GRUBU) return 'Makinesi belli değil';
  if (grup === BITEN_GRUBU) return 'Biten işler';
  const id = grup.slice(makineGrubu('').length);
  const ad = makineler.find((m) => m.id === id)?.ad;
  return ad && ad !== id ? `${id} · ${ad}` : id;
}

// Makinesi belli olmayan iş süzülen makinede de başlayabilir; süzgeç onu gizlemez.
export const suzgectenGecer = (makine: string | null, suzgec: string | null): boolean => suzgec === null || !makine || makine === suzgec;

export interface GrupluIsler { gruplar: { anahtar: string; siralar: number[] }[]; gizli: number }

export function isleriGrupla(isler: readonly Is[], makinesi: (i: number) => string | null, g: Pick<MakineGorunumu, 'makineler' | 'suzgec'>): GrupluIsler {
  const kap = new Map<string, number[]>();
  const oteki: string[] = [];
  let gizli = 0;
  isler.forEach((is, i) => {
    if (is.empty) return;
    const mc = makinesi(i);
    if (!suzgectenGecer(mc, g.suzgec)) { if (is.state !== 'done') gizli++; return; }
    const k = isGrubu(is, mc);
    const l = kap.get(k);
    if (l) l.push(i); else kap.set(k, [i]);
    // İstasyonun listesinde artık olmayan makinenin işi de başlığıyla görünür.
    if (mc && k === makineGrubu(mc) && !g.makineler.some((m) => m.id === mc) && !oteki.includes(k)) oteki.push(k);
  });
  const sira = [CALISAN_GRUBU, ...g.makineler.map((m) => makineGrubu(m.id)), ...oteki, BELIRSIZ_GRUBU, BITEN_GRUBU];
  return { gruplar: sira.flatMap((anahtar) => (kap.has(anahtar) ? [{ anahtar, siralar: kap.get(anahtar)! }] : [])), gizli };
}
