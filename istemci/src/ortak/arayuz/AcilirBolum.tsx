import type { ReactNode } from 'react';
import type { SimgeAdi } from '../tasarim/simgeler.ts';
import { Simge } from './Simge.tsx';
import './acilir-bolum.css';

interface Ozellikler {
  baslik: string;
  // Verilirse başlığın yanında küçük sayı (kaç kayıt saklı) görünür.
  sayi?: number;
  simge?: SimgeAdi;
  // Yalnız ilk açılışta okunur; sonra açıp kapamak kişinindir.
  ilkAcik?: boolean;
  className?: string;
  children: ReactNode;
}

// Yerli <details>: klavye, ekran okuyucu ve sayfa içi arama (Ctrl+F kapalı bölümü açar) tarayıcıdan gelir.
export function AcilirBolum({ baslik, sayi, simge, ilkAcik = false, className, children }: Ozellikler) {
  return (
    <details className={['tc-acilir-bolum', className].filter(Boolean).join(' ')} open={ilkAcik}>
      <summary>
        {simge && <Simge ad={simge} boyut="k" />}
        <span className="tc-acilir-bolum-baslik">{baslik}</span>
        {sayi !== undefined && <span className="tc-acilir-bolum-sayi">{sayi}</span>}
        <span className="tc-acilir-bolum-ok"><Simge ad="chev-right" boyut="k" /></span>
      </summary>
      <div className="tc-acilir-bolum-icerik">{children}</div>
    </details>
  );
}
