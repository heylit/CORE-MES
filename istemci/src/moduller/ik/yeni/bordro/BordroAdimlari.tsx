import type { ReactNode } from 'react';
import { Simge } from '../../../../ortak/arayuz/index.ts';

export interface BordroAdimi { anahtar: string; baslik: string; durum: string; tamam: boolean; eylem: ReactNode }

// Ayı kesinleştirmeden önce bakılacaklar; yalnız bekleyen mesai kesinleştirmeyi durdurur.
export function BordroAdimlari({ adimlar }: { adimlar: readonly BordroAdimi[] }) {
  return (
    <ol className="tc-ikb-adim-seridi" aria-label="Kesinleştirme adımları">
      {adimlar.map((a) => (
        <li key={a.anahtar} data-tamam={a.tamam ? '' : undefined}>
          <Simge ad={a.tamam ? 'check' : 'clock'} />
          <span className="tc-ikb-adim-metin"><b>{a.baslik}</b><small>{a.durum}</small></span>
          {a.eylem}
        </li>
      ))}
    </ol>
  );
}
