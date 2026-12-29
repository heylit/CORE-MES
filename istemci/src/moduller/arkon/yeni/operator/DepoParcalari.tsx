import { useState } from 'react';
import { Simge } from '../../../../ortak/arayuz/index.ts';
import { sayi } from '../cekirdek/bicim.ts';
import type { DepoAdimi, DepoMetinleri } from './DepoTerminali.tsx';

export function DepoAdimlari({ adimlar }: { adimlar: readonly DepoAdimi[] }) {
  return (
    <ol className="tc-ay1-depo-adimlar" aria-label="Adımlar">
      {adimlar.map((a, i) => (
        <li key={a.t}><span className="tc-ay1-depo-adim-no">{i + 1}</span><span><b>{a.t}</b>{a.d ? <small>{a.d}</small> : null}</span>{a.r ? <em className="tc-ay1-etiket">Zorunlu</em> : null}</li>
      ))}
    </ol>
  );
}

// Toplu giriş: sayılan adet bir seferde; hedefi aşamaz (fason fazlası hariç, onu yazarken sunucu sorar).
export function DepoTopluGiris({ metin, kalan, kaydet }: { metin: DepoMetinleri; kalan: number | null; kaydet: (n: number) => void }) {
  const [n, nYaz] = useState('');
  const a = n.trim() === '' ? 0 : Number(n), ad = metin.sayac.toLocaleLowerCase('tr');
  const hata = !Number.isInteger(a) || a < 0 ? 'Tam sayı girin.' : kalan !== null && a > kalan ? `En çok ${sayi(Math.max(0, kalan))} ${ad} girilir.` : null;
  return (
    <div className="tc-ay1-toplu" role="group" aria-label="Toplu giriş">
      <div className="tc-ay1-toplu-ust"><Simge ad="layers" boyut="k" /><span className="tc-ay1-ust-yazi">Toplu giriş</span>{kalan !== null ? <small className="tc-ay1-soluk">{metin.sayac} en çok {sayi(Math.max(0, kalan))}</small> : null}</div>
      <div className="tc-ay1-toplu-satir">
        <label className="tc-ay1-toplu-alan" data-tur="iyi">
          <span className="tc-ay1-ust-yazi">{metin.sayac}</span>
          <input className="tc-ay1-mono" inputMode="numeric" pattern="[0-9]*" value={n} placeholder="0" aria-label={`Toplu ${ad}`} onChange={(e) => nYaz(e.target.value)} />
        </label>
        <button type="button" className="tc-ay1-tus" data-tur="iyi" disabled={hata !== null || a === 0} onClick={() => kaydet(a)}><Simge ad="check" />Kaydet</button>
      </div>
      {hata ? <small className="tc-ay1-hata" role="alert">{hata}</small> : null}
    </div>
  );
}
