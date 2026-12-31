import { useEffect, useRef, type ReactNode } from 'react';
import { emirKapali, emrinKalemleri, type MatrisEmri } from './adim-matrisi.ts';
import type { TopluDurum } from './toplu-durum.ts';

interface Ozellikler {
  emir: MatrisEmri | undefined;
  // null: emir satırı; kutu emrin bütün adımlarını seçer.
  isEmriId: number | null;
  // Alt parçanın satırı: kutu yalnız bu işleri seçer.
  yalniz?: readonly number[] | undefined;
  no: string | null;
  toplu: TopluDurum;
  children: ReactNode;
}
// 5656: toplu yazmada emir ve iş emri numarasının önündeki kutu. Shift ile basınca aynı emirde aradaki adımlar da seçilir.
export function SecimliNo({ emir, isEmriId, yalniz, no, toplu, children }: Ozellikler) {
  const kutu = useRef<HTMLInputElement>(null);
  const kalemler = emir === undefined ? [] : emrinKalemleri(emir).filter((k) => (isEmriId === null ? yalniz?.includes(k.adim.isEmriId) !== false : k.adim.isEmriId === isEmriId));
  const secili = kalemler.filter((k) => toplu.secili.has(k.anahtar)).length;
  const kismi = secili > 0 && secili < kalemler.length;
  useEffect(() => { if (kutu.current) kutu.current.indeterminate = kismi; }, [kismi]);
  const tek = kalemler[0];
  return (
    <span className="tc-as-sec">
      {/* Kutunun boşluğu da kutudur: parmak kenarına denk gelince emir açılmaz. */}
      <label className="tc-as-kutu" onClick={(o) => { o.stopPropagation(); }}>
        <input ref={kutu} type="checkbox" checked={kalemler.length > 0 && secili === kalemler.length} disabled={tek === undefined || emirKapali(tek.emir)}
          aria-label={tek === undefined ? 'Adım yok' : no === null ? `${tek.emir.emirNo} OP ${String(tek.adim.opNo)} seç` : `${no}: bütün adımlarını seç`}
          onChange={() => { if (isEmriId === null) toplu.secimiDegistir(kalemler); }}
          onClick={(o) => { if (isEmriId !== null && tek !== undefined) toplu.adimiSec(tek, o.shiftKey); }} />
      </label>
      {children}
    </span>
  );
}
