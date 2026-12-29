import { useState } from 'react';
import { ayKisa, ayUzun, sayi } from './kurallar.ts';

const EN = 960, BOY = 190, SOL = 56, SAG = 94, ALT = 24, UST = 20;
const biriktir = (l: readonly number[]): number[] => { let t = 0; return l.map((x) => (t += x)); };

// Birikmiş plan ile çıkabilecek adet; iki çizginin arası açıktır. Sayılar tablodadır, eğri gidişi gösterir.
export function Egri({ aylar, talep, karsilanan, acik }: { aylar: readonly string[]; talep: readonly number[]; karsilanan: readonly number[]; acik: readonly number[] }) {
  const [secili, seciliYaz] = useState<number | null>(null);
  const plan = biriktir(talep), cikan = biriktir(karsilanan), son = aylar.length - 1;
  const tavan = Math.max(...plan, ...cikan, 1);
  const X = (i: number): number => SOL + (i * (EN - SOL - SAG)) / Math.max(1, son);
  const Y = (n: number): number => BOY - ALT - (n / tavan) * (BOY - ALT - UST);
  const yol = (l: readonly number[]): string => l.map((x, i) => `${i === 0 ? 'M' : 'L'}${String(X(i))} ${String(Y(x))}`).join(' ');
  const g = secili === null || secili > son ? son : secili;
  const yakin = Math.abs(Y(plan[son]!) - Y(cikan[son]!)) < 16;
  // Uzak dönemde aylar sıklaşır; adları birbirine binmesin.
  const adim = Math.ceil(aylar.length / 14);
  return (
    <section className="tc-ykp-bolum" aria-label="Birikmiş adet">
      <div className="tc-ykp-ust">
        <h2>Birikmiş adet</h2>
        <span className="tc-ykp-lejant"><i data-seri="plan" />Plan</span><span className="tc-ykp-lejant"><i data-seri="cikan" />Çıkabilecek</span>
        <span className="tc-ykp-okuma" role="status">{ayUzun(aylar[g]!)} sonu: plan <b>{sayi(plan[g]!)}</b>, çıkabilecek <b>{sayi(cikan[g]!)}</b>{acik[g]! > 0 ? <>, açık <b>{sayi(acik[g]!)}</b></> : ', açık yok'}</span>
      </div>
      <div className="tc-ykp-kap" tabIndex={0} role="group" aria-label="Birikmiş adet eğrisi">
        <svg className="tc-ykp-egri" viewBox={`0 0 ${String(EN)} ${String(BOY)}`} role="img" aria-label="Aylara göre birikmiş plan ve çıkabilecek adet; sayılar yukarıdaki tabloda" onMouseLeave={() => { seciliYaz(null); }}>
          {[0, 0.5, 1].map((x) => <g key={x}><line x1={SOL} x2={EN - SAG} y1={Y(tavan * x)} y2={Y(tavan * x)} className="tc-ykp-izgara" /><text x={SOL - 8} y={Y(tavan * x) + 4} textAnchor="end">{sayi(tavan * x)}</text></g>)}
          <path className="tc-ykp-alan" d={`${yol(plan)} ${cikan.map((_, i) => `L${String(X(son - i))} ${String(Y(cikan[son - i]!))}`).join(' ')} Z`} />
          <path data-seri="plan" d={yol(plan)} /><path data-seri="cikan" d={yol(cikan)} />
          {secili !== null && <><line x1={X(g)} x2={X(g)} y1={12} y2={BOY - ALT} className="tc-ykp-imlec" /><circle cx={X(g)} cy={Y(plan[g]!)} r={4} data-seri="plan" /><circle cx={X(g)} cy={Y(cikan[g]!)} r={4} data-seri="cikan" /></>}
          <text x={X(son) + 10} y={Y(plan[son]!) + (yakin ? -4 : 4)}>Plan</text><text x={X(son) + 10} y={Y(cikan[son]!) + (yakin ? 12 : 4)}>Çıkabilecek</text>
          {aylar.map((x, i) => (
            <g key={x}>
              {i % adim === 0 && <text x={X(i)} y={BOY - 6} textAnchor="middle">{ayKisa(x)}</text>}
              <rect x={X(i) - 400 / aylar.length} y={0} width={800 / aylar.length} height={BOY} fill="transparent" onMouseEnter={() => { seciliYaz(i); }} onClick={() => { seciliYaz(i); }} />
            </g>
          ))}
        </svg>
      </div>
    </section>
  );
}
