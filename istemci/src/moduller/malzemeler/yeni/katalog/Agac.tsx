import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Simge } from '../../../../ortak/arayuz/index.ts';
import * as K from '../kurallar/index.ts';
import type { KuralBaglami } from '../kurallar/index.ts';
import type { KartKaydi } from '../tipler.ts';
import { agacBos, agacKur, seciliYol, type Dal } from './agac.ts';
import type { FiltreSecimi } from './liste.ts';
import { sekmeSec, TUMU } from './tur-sekmeleri.ts';

export function Agac({ liste, sec, degistir, b }: { liste: readonly KartKaydi[]; sec: FiltreSecimi; degistir: (s: FiltreSecimi) => void; b: KuralBaglami }) {
  const kutu = useRef<HTMLElement>(null);
  const dallar = useMemo(() => agacKur(liste, sec, b), [liste, sec, b]);
  const toplam = useMemo(() => K.filtreUygula(liste, sekmeSec(sec, TUMU), undefined, b).length, [liste, sec, b]);
  const secili = seciliYol(dallar, sec);
  // Dokunulmamış dal, seçim onun üstünde ya da altındaysa açıktır: sekmeden seçilen tür ağaçta da açılır.
  const [elle, elleYaz] = useState<ReadonlyMap<string, boolean>>(new Map());
  const acikMi = (d: Dal) => elle.get(d.yol) ?? secili.includes(d.yol);
  const ac = (d: Dal, acik: boolean) => { elleYaz((o) => new Map(o).set(d.yol, acik)); };

  const tus = (o: KeyboardEvent) => {
    const adim = { ArrowDown: 1, ArrowUp: -1 }[o.key];
    if (adim === undefined) return;
    const l = [...(kutu.current?.querySelectorAll<HTMLButtonElement>('.tc-mk-dal') ?? [])];
    const i = l.findIndex((d) => d.parentElement?.contains(document.activeElement));
    o.preventDefault();
    l[Math.min(l.length - 1, Math.max(0, i + adim))]?.focus();
  };
  const dalTusu = (d: Dal) => (o: KeyboardEvent) => {
    if (d.alt.length === 0 || (o.key !== 'ArrowRight' && o.key !== 'ArrowLeft')) return;
    o.preventDefault();
    ac(d, o.key === 'ArrowRight');
  };

  const ciz = (l: readonly Dal[]) => (
    <ul>
      {l.map((d) => {
        const acik = acikMi(d);
        const buDal = secili[secili.length - 1] === d.yol;
        return (
          <li key={d.yol}>
            <div className="tc-mk-dal-satir" data-secili={buDal ? '' : undefined} onKeyDown={dalTusu(d)}>
              {d.alt.length > 0
                ? <button type="button" className="tc-mk-dal-ac" aria-expanded={acik} aria-label={`${d.ad} alt dalları`} onClick={() => { ac(d, !acik); }}><Simge ad="chev-right" boyut="k" /></button>
                : <span className="tc-mk-dal-ac" />}
              <button type="button" className="tc-mk-dal" aria-current={buDal ? 'true' : undefined} onClick={() => { degistir(d.sec); if (d.alt.length > 0) ac(d, true); }}>
                <span>{d.ad}</span><small>{d.sayi}</small>
              </button>
            </div>
            {acik && d.alt.length > 0 && ciz(d.alt)}
          </li>
        );
      })}
    </ul>
  );
  const hepsi = agacBos(sec);
  return (
    <nav ref={kutu} className="tc-mk-agac" aria-label="Malzeme ağacı" onKeyDown={tus}>
      <div className="tc-mk-dal-satir" data-secili={hepsi ? '' : undefined}>
        <button type="button" className="tc-mk-dal" aria-current={hepsi ? 'true' : undefined} onClick={() => { degistir(sekmeSec(sec, TUMU)); }}>
          <span>Bütün malzemeler</span><small>{toplam}</small>
        </button>
      </div>
      {ciz(dallar)}
    </nav>
  );
}
