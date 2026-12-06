import type { SimgeAdi } from '../tasarim/simgeler.ts';
import { Dugme } from './Dugme.tsx';
import './filtre-cipleri.css';

export interface FiltreCipi<T extends string = string> {
  deger: T;
  baslik: string;
  simge?: SimgeAdi;
}

// Tek seçimli süzgeç çipleri: küçük, kenarsız; seçili çip koyu dolgulu. Tablo araç çubuğu da bunu kullanır.
export function FiltreCipleri<T extends string>({ etiket, secenekler, secili, sec }: {
  etiket: string; secenekler: readonly FiltreCipi<T>[]; secili: T; sec: (deger: T) => void;
}) {
  return (
    <div className="tc-tablo-cipler" role="group" aria-label={etiket}>
      {secenekler.map((c) => (
        <Dugme key={c.deger} simge={c.simge} aria-pressed={c.deger === secili} onClick={() => { sec(c.deger); }}>
          {c.baslik}
        </Dugme>
      ))}
    </div>
  );
}
