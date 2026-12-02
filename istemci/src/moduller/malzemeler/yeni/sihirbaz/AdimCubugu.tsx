import { useEffect, useRef, useState } from 'react';
import { Simge } from '../../../../ortak/arayuz/index.ts';
import * as K from '../kurallar/index.ts';
import * as S from '../sabitler/index.ts';
import type { KuralBaglami } from '../kurallar/index.ts';
import type { Taslak } from './durum.ts';
import type { TurAdimi } from '../kurallar/index.ts';

export interface SihirbazAdimi {
  ad: string;
  help?: string;
  ozel?: string;
  // Adımın yerinde iş: adım numarası (hammaddede 0-6), genel türlerde turAdimlari sırası (0 tür seçimi).
  no: number;
  tamam: boolean;
  sorunlu: boolean;
  gidilir: boolean;
  // Adımda seçilen değerin kısa yazısı (4158 a): şeritte adın altında durur; yoksa boş.
  deger?: string;
}

// Prototipte `curSteps` + `renderSteps`: hammadde STEPS (7 adım), öteki türler "Malzeme türü" + turAdimlari.
export function adimlariKur(d: Taslak, b: KuralBaglami, etkin?: number): SihirbazAdimi[] {
  const genel = K.isGen(d, b);
  const ham: TurAdimi[] = genel ? [{ ad: 'Malzeme türü', help: 'Ne oluşturacağını seç.' }, ...(K.turAdimlari(d, b))] : S.STEPS;
  const son = ham.length - 1;
  const sorunlu = new Set(K.compatIssues(d, b).filter((i) => i.s === 'no').map((i) => i.step));
  const adim = etkin ?? -1;
  const gezildi = (i: number) => (genel
    ? i < adim || K.stepOk(i, d, b)
    : i < adim || (i === 2 && !!d.form) || (i === 1 && !!d.grade) || (i === 0 && !!d.fam));
  return ham.map((s, i) => ({
    ad: s.ad,
    help: s.help,
    ozel: typeof s.ozel === 'string' ? s.ozel : undefined,
    no: i,
    tamam: i !== adim && K.stepOk(i, d, b) && K.canGo(d, i, b) && i < son && gezildi(i),
    sorunlu: genel ? sorunlu.has(i) : (i === 2 || i === 3) && sorunlu.has(i),
    gidilir: K.canGo(d, i, b),
  }));
}

// 4158 a: adımlar üstte yatay şerittir; her adımın altında seçilen değer yazar. Dar alanda şerit yerine "Adım n/N" ve ilerleme çubuğu.
// Dar alanda "Adım n/N" düğmesi adım listesini açar; adıma basınca liste kapanır.
export function AdimCubugu({ adimlar, etkin, git }: { adimlar: readonly SihirbazAdimi[]; etkin: number; git: (i: number) => void }) {
  const su = adimlar[etkin];
  const [acik, acikYaz] = useState(false);
  const liste = useRef<HTMLOListElement>(null);
  // Şerit sığmazsa yatay kayar; etkin adım her değişişte görünür alana getirilir (yalnız yatay, sayfa kaymaz).
  useEffect(() => {
    const ol = liste.current;
    const li = ol?.children[etkin] as HTMLElement | undefined;
    if (!ol || !li) return;
    if (li.offsetLeft < ol.scrollLeft) ol.scrollLeft = li.offsetLeft;
    else if (li.offsetLeft + li.offsetWidth > ol.scrollLeft + ol.clientWidth) ol.scrollLeft = li.offsetLeft + li.offsetWidth - ol.clientWidth;
  }, [etkin]);
  return (
    <nav className={acik ? 'tc-my-adimlar tc-my-adimlar-acik' : 'tc-my-adimlar'} aria-label="Adımlar">
      <button type="button" className="tc-my-adim-dar" aria-expanded={acik} aria-label={`Adım ${String(etkin + 1)}/${String(adimlar.length)}, adım listesi`} onClick={() => { acikYaz(!acik); }}>
        <span><b>Adım {etkin + 1}/{adimlar.length}</b> · {su?.ad}</span>
        <Simge ad="chev-right" />
        <progress className="tc-my-ilerleme" max={adimlar.length} value={etkin + 1} aria-hidden="true" />
      </button>
      <ol ref={liste}>
        {adimlar.map((s, i) => {
          const tamam = i !== etkin && s.tamam;
          const sinif = ['tc-my-adim', tamam && 'tc-my-adim-tamam', s.sorunlu && 'tc-my-adim-sorun'].filter(Boolean).join(' ');
          const deger = i <= etkin || tamam ? s.deger : undefined;
          return (
            <li key={`${String(i)}-${s.ad}`}>
              <button
                type="button" className={sinif} aria-current={i === etkin ? 'step' : undefined} disabled={!s.gidilir}
                onClick={() => { acikYaz(false); git(i); }}
              >
                <span className="tc-my-adim-no" aria-hidden="true">{i + 1}</span>
                <span className="tc-my-adim-ad">{s.ad}</span>
                {s.sorunlu
                  ? <span className="tc-my-adim-isaret" aria-hidden="true"><Simge ad="alert" /></span>
                  : tamam && <span className="tc-my-adim-isaret" aria-hidden="true"><Simge ad="check" /></span>}
                <span className="tc-my-adim-deger" aria-hidden={deger ? undefined : true}>{deger || '—'}</span>
                {s.sorunlu && <span className="tc-my-gizli">(uyumsuz seçim var)</span>}
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
