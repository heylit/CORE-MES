import type { ReactNode } from 'react';
import { Rozet, Simge } from '../../../ortak/arayuz/index.ts';
import type { SiddetUyarisiMetni } from './kontrol-plani.ts';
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

// 4207-7c: sınıf PFMEA şiddetiyle uyuşmazsa sınıfın yanında uyarı: simge + kısa metin ("Şiddet 8 · 9-10 beklenir"), dokunmatikte de okunur;
// tam metin başlıkta ve ekran okuyucuda. Sınıf ve uyarı aynı hücrede aralıklı durur.
export function SiddetUyarisi({ uyari }: { uyari: SiddetUyarisiMetni }) {
  return (
    <span title={uyari.tam}>
      <Rozet ton="uyari" gorunum="cizgi"><Simge ad="alert" boyut="k" />{uyari.kisa}<span className="tc-gizli-etiket"> · {uyari.tam}</span></Rozet>
    </span>
  );
}
export const SinifVeUyari = ({ children }: { children: ReactNode }) => <span className="km-st-sinif-uyari">{children}</span>;
