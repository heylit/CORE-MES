import { useContext, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import type { SimgeAdi } from '../tasarim/simgeler.ts';
import { KucukDurum, OneGetirBaglami, SeritSayisi, type SayiTonu } from './grafik/kucuk.tsx';
import { Simge } from './Simge.tsx';
import './mini-pano.css';

export type MiniPanoTonu = 'dikkat' | 'uyari' | 'notr';

interface KutucukOzellikleri {
  baslik: string;
  simge: SimgeAdi;
  // undefined: yükleniyor; null: veri yok (sıfır uydurulmaz).
  sayi: number | null | undefined;
  altMetin: string;
  // Değer null iken yazılan neden.
  bosMetin?: string;
  // Ton yalnız sayı sıfırdan büyükken görünür.
  ton?: MiniPanoTonu;
  // Ana pencerede açılacak liste; satır sayısı sayi ile aynıdır. Böyle bir listesi olmayan sayı basılmaz.
  yol?: string | undefined;
}

// Tıklanınca ana pencere o sayfaya gider; pencere yerinde kalır.
export function MiniPanoKutucugu({ baslik, simge, sayi, altMetin, bosMetin = 'veri yok', ton = 'notr', yol }: KutucukOzellikleri) {
  const git = useNavigate();
  const oneGetir = useContext(OneGetirBaglami);
  const ortak = { className: 'tc-mp-kutu', 'data-ton': typeof sayi === 'number' && sayi > 0 ? ton : undefined, 'data-bos': sayi === null ? '' : undefined };
  const ic = (
    <>
      <span className="tc-mp-kutu-baslik"><Simge ad={simge} boyut="k" />{baslik}{yol !== undefined && <span className="tc-mp-kutu-ok"><Simge ad="chev-right" boyut="k" /></span>}</span>
      <strong className="tc-mp-kutu-sayi">{sayi === undefined ? '…' : sayi === null ? '—' : sayi.toLocaleString('tr-TR')}</strong>
      <span className="tc-mp-kutu-alt">{sayi === null ? bosMetin : altMetin}</span>
    </>
  );
  return yol === undefined ? <div {...ortak}>{ic}</div>
    : <button type="button" {...ortak} onClick={() => { void git(yol); oneGetir(); }}>{ic}</button>;
}

// Panonun şeritteki tek sayısı.
export function MiniPanoSeridi({ sayi, birim, ton }: { sayi: number | null | undefined; birim: string; ton?: SayiTonu }) {
  if (sayi === undefined || sayi === null) return <KucukDurum durum={sayi} kip="serit" />;
  return <SeritSayisi deger={sayi.toLocaleString('tr-TR')} birim={birim} ton={sayi > 0 ? ton : undefined} />;
}

export function MiniPanoIzgarasi({ children }: { children: ReactNode }) {
  return <div className="tc-mp-izgara">{children}</div>;
}
