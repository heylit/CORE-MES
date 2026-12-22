import { useId, type ReactNode } from 'react';
import { Simge } from '../../ortak/arayuz/index.ts';
import './duzenle.css';

// 4710: düzenleme penceresinde değişmeyen alan. Form kutusuyla aynı yerde ve boyda durur; kilit simgesi ve nedeni yazılıdır. Eylemi olan alan
// (adet) kendi penceresinde değişir, kilit taşımaz.
export function KilitliAlan({ etiket, deger, neden = null, eylem }: { etiket: string; deger: ReactNode; neden?: string | null; eylem?: ReactNode }) {
  const id = useId();
  return (
    <div className="tc-alan">
      <span className="tc-alan-etiket" id={id}>{etiket}</span>
      <div className="tc-ed-kilitli" role="group" aria-labelledby={id} aria-describedby={neden === null ? undefined : `${id}-neden`}>
        {eylem === undefined && <Simge ad="lock" boyut="k" />}
        <span>{deger ?? '—'}</span>
        {eylem}
      </div>
      {neden !== null && <p className="tc-alan-alt" id={`${id}-neden`}>{neden}</p>}
    </div>
  );
}

export function DuzenleNotu({ simge = 'lock', children }: { simge?: 'lock' | 'alert'; children: ReactNode }) {
  return <p className="tc-ed-not"><Simge ad={simge} boyut="k" /><span>{children}</span></p>;
}
