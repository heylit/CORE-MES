import { useState } from 'react';
import { Dugme } from '../../../../ortak/arayuz/index.ts';
import { emirKuyrugu } from '../ortak/emir-no.ts';
import { gunYaz } from '../siparis/kurallar.ts';
import type { PlanVerisi } from '../tipler.ts';
import type { SatisKaydi } from './kurallar.ts';

const GUN = 24;
const ADIM = 21;
// Sipariş, son iş emrinin plana göre bittiği günde durur. Takvime girmeyen kayıt (bitişi yok, günü geçmiş, daha ileride) sayıyla söylenir.
export function Takvim({ l, D, simdi, acik, ac, siparissiz }: { l: readonly SatisKaydi[]; D: PlanVerisi; simdi: number; acik: string | null; ac: (id: string) => void; siparissiz: boolean }) {
  const [gunler, gunlerYaz] = useState(ADIM); const bugun = Math.floor(simdi / GUN);
  const gunu = (x: SatisKaydi): number | null => (x.son === null ? null : Math.floor(x.son / GUN));
  const say = (f: (g: number | null) => boolean): number => l.filter((x) => f(gunu(x))).length;
  const bitissiz = say((g) => g === null), gecmis = say((g) => g !== null && g < bugun), ileride = say((g) => g !== null && g >= bugun + gunler);
  return (
    <>
      <p className="tc-yp-soluk">
        {siparissiz ? 'İş emri plana göre bittiği günde durur.' : 'Sipariş, son iş emrinin plana göre bittiği günde durur.'}
        {bitissiz > 0 && ` Bitişi olmayan ${String(bitissiz)} kayıt takvimde yok.`}{gecmis > 0 && ` Planda bitiş günü geçmiş ${String(gecmis)} kayıt takvimde yok.`}
      </p>
      <div className="tc-yps-takvim">
        {Array.from({ length: gunler }, (_, i) => {
          const g = bugun + i; const gl = l.filter((x) => gunu(x) === g); const ad = gunYaz(D, g * GUN);
          return (
            <section key={g} data-bugun={i === 0 ? '' : undefined} aria-label={ad}>
              <h3>{i === 0 ? `Bugün, ${ad}` : ad}{gl.length > 0 && <b>{gl.length}</b>}</h3>
              {gl.map((x) => (
                <button key={x.id} type="button" data-ton={x.agir.ton} data-acik={x.id === acik ? '' : undefined} aria-pressed={x.id === acik} onClick={() => { ac(x.id); }}>
                  <b>{x.siparissiz || x.gizli ? emirKuyrugu(x.no) : x.no}</b><span>{x.musteri ?? x.urun}</span>
                </button>
              ))}
            </section>
          );
        })}
      </div>
      {ileride > 0 && <Dugme simge="down" onClick={() => { gunlerYaz((n) => n + ADIM); }}>Sonraki 3 haftayı göster ({ileride} kayıt daha)</Dugme>}
    </>
  );
}
