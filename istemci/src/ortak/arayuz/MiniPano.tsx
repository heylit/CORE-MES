import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import type { SimgeAdi } from '../tasarim/simgeler.ts';
import { Simge } from './Simge.tsx';
import './mini-pano.css';

export type MiniPanoTonu = 'dikkat' | 'uyari' | 'notr';

interface KutucukOzellikleri {
  baslik: string;
  simge: SimgeAdi;
  // undefined: yükleniyor; null: veri yok (sıfır uydurulmaz).
  sayi: number | null | undefined;
  altMetin: string;
  // Ton yalnız sayı sıfırdan büyükken görünür.
  ton?: MiniPanoTonu;
  // Ana pencerede açılacak adres.
  yol: string;
}

// Tıklanınca ana pencere o sayfaya gider; pencere yerinde kalır.
export function MiniPanoKutucugu({ baslik, simge, sayi, altMetin, ton = 'notr', yol }: KutucukOzellikleri) {
  const git = useNavigate();
  return (
    <button
      type="button"
      className="tc-mp-kutu"
      data-ton={typeof sayi === 'number' && sayi > 0 ? ton : undefined}
      data-bos={sayi === null ? '' : undefined}
      onClick={() => { void git(yol); window.focus(); }}
    >
      <span className="tc-mp-kutu-baslik"><Simge ad={simge} boyut="k" />{baslik}</span>
      <strong className="tc-mp-kutu-sayi">{sayi === undefined ? '…' : sayi === null ? '—' : sayi.toLocaleString('tr-TR')}</strong>
      <span className="tc-mp-kutu-alt">{sayi === null ? 'veri yok' : altMetin}</span>
    </button>
  );
}

export function MiniPanoIzgarasi({ children }: { children: ReactNode }) {
  return <div className="tc-mp-izgara">{children}</div>;
}
