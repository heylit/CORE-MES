import type { ReactNode } from 'react';
import { Simge } from '../../../ortak/arayuz/Simge.tsx';
import type { MrpNotu } from './kurallar.ts';
import './mrp-not.css';

// 4620 D7d1/D7d2a: MRP sayısı ve altındaki notlar (revizyon, hazır lot). Plan MRP tablosu ve emrin MRP fişi aynı biçimi kullanır:
// tek ikon ve stil, hepsi sağa dayalı; ek (emir no) kendi satırında bölünmeden durur.
export function MrpNotlu({ deger, notlar }: { deger: ReactNode; notlar: readonly (MrpNotu | string)[] }) {
  if (notlar.length === 0) return <>{deger}</>;
  return (
    <span className="tc-mrp-sayi-notlu">
      {deger}
      {notlar.map((n) => {
        const x = typeof n === 'string' ? { metin: n, ek: null } : n;
        return (
          <small key={`${x.metin}${x.ek ?? ''}`} className="tc-mrp-sayi-not">
            <Simge ad="box" boyut="k" />
            <span>{x.metin}{x.ek !== null && <span className="tc-mrp-sayi-not-ek">{x.ek}</span>}</span>
          </small>
        );
      })}
    </span>
  );
}
