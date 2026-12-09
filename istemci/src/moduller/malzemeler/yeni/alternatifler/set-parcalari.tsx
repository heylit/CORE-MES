import type { KeyboardEvent } from 'react';
import type { AlternatifSeti } from '#paylasilan/sozlesme/malzeme-alternatifleri.ts';
import type { KatalogKarti } from '../tipler.ts';
import { islemleri } from './tablo.ts';

// 3572 a, 3593: alternatif kartı (veride set) alan kipleri ve ortak parçaları. Birebir ana kartın değerini izler, Bunlardan biri işaretli
// değerlerden birini, Serbest hepsini kabul eder; ölçüde Pay ana ölçünün altı ve üstü, Aralık en az ve en çok. Alternatif kartı 4280'den
// beri yeni kart sihirbazında açılır (sihirbaz/alternatif.tsx); bu parçaları ortak kart penceresi de kullanır.
export type ListeAlani = 'form' | 'kalite' | 'durum' | 'islem' | 'tolerans' | 'standart' | 'yuzey';
export type ListeKipi = 'birebir' | 'biri' | 'serbest';
export type OlcuKipi = 'birebir' | 'pay' | 'aralik' | 'serbest';
export const LISTE_ALANLARI: readonly { alan: ListeAlani; ad: string }[] = [
  { alan: 'form', ad: 'Form' }, { alan: 'kalite', ad: 'Kalite' }, { alan: 'durum', ad: 'Durum' }, { alan: 'islem', ad: 'İşlem' },
  { alan: 'tolerans', ad: 'Ölçü toleransı' }, { alan: 'standart', ad: 'Standart' }, { alan: 'yuzey', ad: 'Yüzey' },
];
export const LISTE_KIPLERI: readonly { kip: ListeKipi; ad: string }[] = [{ kip: 'birebir', ad: 'Birebir' }, { kip: 'biri', ad: 'Bunlardan biri' }, { kip: 'serbest', ad: 'Serbest' }];
export const OLCU_KIPLERI: readonly { kip: OlcuKipi; ad: string }[] = [
  { kip: 'birebir', ad: 'Birebir' }, { kip: 'pay', ad: 'Pay' }, { kip: 'aralik', ad: 'Aralık' }, { kip: 'serbest', ad: 'Serbest' },
];
// Sette taşınan ölçüler (sözleşmedeki OLCU_NITELIKLERI; istemci sözleşmeyi yalnız tip olarak ithal eder).
export const OLCU_SET = new Set<string>(['d', 's', 'a', 'b', 't', 'D', 'h', 'l']);
export const sayiOku = (x: string): number | null => (x.trim() === '' ? null : Number(x.replace(',', '.')));
const metin = (v: number | null) => (v === null ? '' : String(v));
export interface ListeDurumu { kip: ListeKipi; degerler: string[] }
export interface OlcuDurumu { kip: OlcuKipi; alt: string; ust: string; payAlt: string; payUst: string }
export const BOS_OLCU: OlcuDurumu = { kip: 'serbest', alt: '', ust: '', payAlt: '', payUst: '' };

export function katalogDegerleri(kartlar: readonly KatalogKarti[]): Record<ListeAlani, string[]> {
  const kume = (f: (k: KatalogKarti) => readonly (string | null | undefined)[]) =>
    [...new Set(kartlar.filter((k) => k.kayit.tur === 'hammadde').flatMap(f).filter((x): x is string => typeof x === 'string' && x.trim() !== ''))]
      .sort((a, b) => a.localeCompare(b, 'tr'));
  const secenek = (k: KatalogKarti, ad: string) => { const v = (k.kayit.opts as Record<string, unknown> | undefined)?.[ad]; return typeof v === 'string' ? v : null; };
  return {
    form: kume((k) => [k.kayit.form]), kalite: kume((k) => [k.kayit.grade]), durum: kume((k) => [secenek(k, 'durum')]),
    islem: kume((k) => islemleri(k)), tolerans: kume((k) => [k.kayit.tol]),
    standart: kume((k) => (k.kayit.stds as string[] | undefined) ?? []), yuzey: kume((k) => [secenek(k, 'yuzey')]),
  };
}

export function ilkListe(kayit: Pick<AlternatifSeti, 'nitelikler'> | null, anadan: boolean): Record<ListeAlani, ListeDurumu> {
  return Object.fromEntries(LISTE_ALANLARI.map(({ alan }) => {
    if (anadan) return [alan, { kip: 'birebir', degerler: [] }];
    const x = kayit?.nitelikler.find((n) => n.nitelik === alan);
    if (!x) return [alan, { kip: 'serbest', degerler: [] }];
    return [alan, x.kip === 'birebir' ? { kip: 'birebir', degerler: [] } : { kip: 'biri', degerler: x.degerler ?? [] }];
  })) as Record<ListeAlani, ListeDurumu>;
}
export function ilkOlcu(kayit: Pick<AlternatifSeti, 'nitelikler'> | null, anadan: boolean, anaOlculeri: readonly string[]): Record<string, OlcuDurumu> {
  if (anadan) return Object.fromEntries(anaOlculeri.map((a) => [a, { ...BOS_OLCU, kip: 'birebir' }]));
  return Object.fromEntries((kayit?.nitelikler ?? []).filter((x) => OLCU_SET.has(x.nitelik)).map((x) => [x.nitelik, {
    kip: x.kip === 'birebir' || x.kip === 'pay' ? x.kip : 'aralik', alt: metin(x.alt), ust: metin(x.ust), payAlt: metin(x.payAlt), payUst: metin(x.payUst),
  }]));
}

export function KipSecici<K extends string>({ ad, kipler, deger, degistir }: {
  ad: string; kipler: readonly { kip: K; ad: string }[]; deger: K; degistir: (k: K) => void;
}) {
  const tus = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const i = kipler.findIndex((k) => k.kip === deger);
    const j = (i + (e.key === 'ArrowRight' ? 1 : kipler.length - 1)) % kipler.length;
    degistir(kipler[j]!.kip);
    (e.currentTarget.children[j] as HTMLElement | undefined)?.focus();
  };
  return (
    <div className="tc-kalt-kip" role="radiogroup" aria-label={`${ad} kipi`} onKeyDown={tus}>
      {kipler.map((k) => (
        <button key={k.kip} type="button" role="radio" aria-checked={deger === k.kip} tabIndex={deger === k.kip ? 0 : -1} onClick={() => degistir(k.kip)}>{k.ad}</button>
      ))}
    </div>
  );
}

export function CipAlani({ baslik, degerler, secili, ad = (x: string) => x, degistir }: {
  baslik: string; degerler: readonly string[]; secili: readonly string[]; ad?: (x: string) => string; degistir: (d: string) => void;
}) {
  return (
    <fieldset className="tc-kalt-cipler">
      <legend>{baslik}</legend>
      {degerler.length === 0 ? <span className="tc-alt-soluk">Katalogda değer yok</span> : degerler.map((d) => (
        <button key={d} type="button" className="tc-kalt-cip" aria-pressed={secili.includes(d)} onClick={() => degistir(d)}>{ad(d)}</button>
      ))}
    </fieldset>
  );
}
