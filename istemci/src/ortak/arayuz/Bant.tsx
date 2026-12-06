import type { ReactNode } from 'react';
import type { SimgeAdi } from '../tasarim/simgeler.ts';
import { Simge } from './Simge.tsx';
import './bant.css';

export type BantTonu = 'bilgi' | 'tamam' | 'uyari' | 'hata';

const SIMGE: Record<BantTonu, SimgeAdi> = { bilgi: 'flag', tamam: 'check', uyari: 'alert', hata: 'alert' };

interface Ozellikler {
  ton?: BantTonu;
  baslik?: ReactNode;
  // Metnin altında tam genişlikte durur (bağlantı ya da düğme); dar ekranda sarar.
  eylem?: ReactNode;
  // Ekran okuyucu: hata hemen okunur (alert), işlem sonucu sırayla okunur (status), sayfayla gelen sabit açıklama okunmaz (note).
  rol?: 'alert' | 'status' | 'note';
  children: ReactNode;
}

// Sayfa içi uyarı ve bilgi bandı: renk tek başına anlam taşımaz, simge ve metin her zaman yazılır.
export function Bant({ ton = 'bilgi', baslik, eylem, rol, children }: Ozellikler) {
  return (
    <div className={`tc-bant tc-bant-${ton}`} role={rol ?? (ton === 'hata' ? 'alert' : 'status')}>
      <Simge ad={SIMGE[ton]} boyut="k" />
      <div className="tc-bant-govde">
        {baslik !== undefined && <strong className="tc-bant-baslik">{baslik}</strong>}
        <div>{children}</div>
        {eylem !== undefined && <div className="tc-bant-eylem">{eylem}</div>}
      </div>
    </div>
  );
}
