import { Rozet } from '../../../ortak/arayuz/index.ts';
import { sinifTonu } from '../../proses/disari.ts';
import { sinifBasligi } from './matris.ts';

// 4207: sınıf kısaltması (CC, KK, SC, IC) anlamıyla birlikte okunur; fareyle başlık, ekran okuyucuya gizli metin. PFMEA da bunu kullanır.
export function SinifRozeti({ sinif, gorunum }: { sinif: string; gorunum?: 'dolu' | 'cizgi' }) {
  const baslik = sinifBasligi(sinif);
  return (
    <span title={baslik === null ? undefined : `${sinif} · ${baslik}`}>
      <Rozet ton={sinifTonu(sinif)} gorunum={gorunum}>{sinif}{baslik !== null && <span className="tc-gizli-etiket"> · {baslik}</span>}</Rozet>
    </span>
  );
}
