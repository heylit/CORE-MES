import type { ReactNode } from 'react';
import { Simge } from '../../../../../ortak/arayuz/index.ts';
import type { PanoIsi } from '#paylasilan/sozlesme/uretim-panosu.ts';
import { basHarfler, GECIKECEK, HAL_SIMGESI, halAdi, kisaAn, oran, type Kutucuk } from './kurallar.ts';

// Ölçü veriden gelir: değer değişken olarak yazılır, biçimi canli.css verir.
export const olcu = (d: Readonly<Record<`--tc-cn-${string}`, string>>) => (el: HTMLElement | null): void => { for (const [ad, deger] of Object.entries(d)) el?.style.setProperty(ad, deger); };

export function Halka({ is, buyuk = false }: { is: PanoIsi; buyuk?: boolean }) {
  const y = String(oran(is));
  return (
    <span className="tc-cn-halka" data-buyuk={buyuk || undefined} role="img" aria-label={`Yüzde ${y} bitti`}>
      <svg viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15.9" pathLength="100" /><circle cx="18" cy="18" r="15.9" pathLength="100" strokeDasharray={`${y} 100`} /></svg>
      <b>%{y}</b>
    </span>
  );
}
export const Damga = ({ ad, buyuk = false }: { ad: string; buyuk?: boolean }) => <span className="tc-cn-damga" data-buyuk={buyuk || undefined} aria-hidden="true">{basHarfler(ad)}</span>;

// Bant: hâl solda, süre sağda. Neden ya da uyarı aynı satırdadır, kartın boyu değişmez. sade: kişinin girdiği neden yazılmaz.
export function MakineBandi({ k, sade = false }: { k: Kutucuk; sade?: boolean }) {
  const not = (sade ? k.ortukNeden : k.neden) ?? k.uyari;
  return (
    <span className="tc-cn-bant">
      <Simge ad={HAL_SIMGESI[k.hal]} boyut="k" /><b>{halAdi(k.hal)}</b>{not === null ? null : <span className="tc-cn-bant-not" title={not}>{not}</span>}
      {k.sure === null ? null : <span className="tc-cn-bant-sure">{k.sure}</span>}
    </span>
  );
}
export function Sayilar({ l }: { l: readonly { ad: string; deger: ReactNode; ton?: 'stop' }[] }) {
  return <span className="tc-cn-sayilar">{l.map((x) => <span key={x.ad} data-ton={x.ton}><small>{x.ad}</small><b>{x.deger}</b></span>)}</span>;
}
// Yetişmeyecek iş yalnız renkle değil simgeyle de söylenir.
export const PlanBitisi = ({ i, simdi }: { i: PanoIsi; simdi: number }) => (
  <>{i.biter === null ? '—' : kisaAn(i.biter, simdi)}{i.gecikecek === true ? <span className="tc-cn-gec" role="img" aria-label={GECIKECEK} title={GECIKECEK}><Simge ad="alert" boyut="k" /></span> : null}</>
);
export const isSayilari = (i: PanoIsi, simdi: number): { ad: string; deger: ReactNode; ton?: 'stop' }[] => [
  { ad: 'Biten', deger: i.biten }, { ad: 'Hedef', deger: i.adet },
  { ad: 'Plan bitişi', deger: <PlanBitisi i={i} simdi={simdi} />, ...(i.gecikecek ? { ton: 'stop' as const } : {}) },
];
export const Cubuk = ({ is }: { is: PanoIsi }) => <span className="tc-cn-cubuk" aria-hidden="true"><span ref={olcu({ '--tc-cn-en': `${String(oran(is))}%` })} /></span>;
