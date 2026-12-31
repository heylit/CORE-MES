import { Rozet } from '../../../../ortak/arayuz/index.ts';
import { YOK } from '../bicim.ts';
import { aqlMetni, type PlanHucresi, type Sinif } from './hesap.ts';

export function PlanTablosu({ satirlar, bulunan }: { satirlar: readonly PlanHucresi[]; bulunan?: Record<Sinif, number | null | undefined> }) {
  return (
    <div className="tc-km2-kaydir">
      <table className="tc-km2-tablo">
        <thead>
          <tr>
            <th>Sınıf</th><th>AQL</th><th>Kod</th><th className="tc-km2-sag">Numune (n)</th><th className="tc-km2-sag">Kabul (Ac)</th><th className="tc-km2-sag">Ret (Re)</th>
            {bulunan && <><th className="tc-km2-sag">Bulunan</th><th>Sonuç</th></>}
            <th>Not</th>
          </tr>
        </thead>
        <tbody>
          {satirlar.map((r) => {
            const p = r.p;
            if (!p) return <tr key={r.c}><td>{r.c}</td><td colSpan={bulunan ? 8 : 6} className="tc-km2-soluk">Parti büyüklüğü girin</td></tr>;
            const f = bulunan?.[r.c];
            const ok = f == null ? null : Number(f) <= p.ac;
            return (
              <tr key={r.c}>
                <td><b>{r.c}</b></td><td>{aqlMetni(r.a)}</td><td>{p.kodK}</td>
                <td className="tc-km2-sag"><b className="tc-km2-buyuk">{p.n}</b></td>
                <td className="tc-km2-sag"><b className="tc-km2-buyuk tc-km2-iyi">{p.ac}</b></td>
                <td className="tc-km2-sag"><b className="tc-km2-buyuk tc-km2-kotu">{p.re}</b></td>
                {bulunan && (
                  <>
                    <td className="tc-km2-sag">{f ?? YOK}</td>
                    <td>{ok == null ? <span className="tc-km2-soluk">{YOK}</span> : <Rozet ton={ok ? 'tamam' : 'hata'}>{ok ? 'Kabul' : 'Ret'}</Rozet>}</td>
                  </>
                )}
                <td className="tc-km2-kucuk">{p.not}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
