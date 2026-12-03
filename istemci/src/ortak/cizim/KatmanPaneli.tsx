import type { ReactNode } from 'react';
import { Dugme, Simge } from '../arayuz/index.ts';
import './katman-paneli.css';
import {
  KATMAN_KIPLERI, KATMAN_KIPI_ADI, degistir, gorunurMu, kipSec, yalnizBu,
  type KatmanGorunumu, type KatmanOzeti,
} from './isaret/katmanlar.ts';

// 4184 yerleşim A: görüntünün yanında katman paneli. Kök kilitli ilk satırdır; her katmanın renk şeridi, adı, "Yalnız bu" ve
// göz düğmesi vardır. Dar ekranda yerleşimi çağıran kurar (panel görüntünün altına iner). Eylemler (katman ekle, görünümü dışa ver) çağıranındır.
export function KatmanPaneli({ kokAdi, katmanlar, gorunum, degisti, eylemler, not }: {
  kokAdi: string;
  katmanlar: readonly KatmanOzeti[];
  gorunum: KatmanGorunumu;
  degisti: (g: KatmanGorunumu) => void;
  eylemler?: ReactNode;
  not?: ReactNode;
}) {
  return (
    <section className="tc-katman" aria-label="Katmanlar">
      <div className="tc-katman-kip" role="group" aria-label="Görünüm">
        {KATMAN_KIPLERI.map((k) => (
          <button
            key={k} type="button" aria-pressed={gorunum.kip === k}
            className={gorunum.kip === k ? 'tc-katman-kip-dugme tc-katman-kip-secili' : 'tc-katman-kip-dugme'}
            onClick={() => { degisti(kipSec(gorunum, k)); }}
          >{KATMAN_KIPI_ADI[k]}</button>
        ))}
      </div>
      <ul className="tc-katman-liste">
        <li className="tc-katman-satir">
          <span className="tc-katman-serit tc-katman-serit-kok" aria-hidden="true" />
          <span className="tc-katman-ad"><b>{kokAdi}</b><small>Orijinal dosya, değişmez</small></span>
          <span className="tc-katman-kilit" title="Kök her zaman görünür"><Simge ad="lock" /></span>
        </li>
        {katmanlar.map((k) => {
          const acik = gorunurMu(gorunum, katmanlar, k.anahtar);
          return (
            <li key={k.anahtar} className={acik ? 'tc-katman-satir' : 'tc-katman-satir tc-katman-kapali'}>
              <span className={`tc-katman-serit tc-katman-renk-${k.renk}`} aria-hidden="true" />
              <span className="tc-katman-ad">
                <b title={k.ad}>{k.ad}</b>
                <small>{k.tur === 'ortu' ? 'Örtü · ' : ''}{k.alt}</small>
                {k.kaynak && <small className="tc-katman-kaynak"><Simge ad="lock" /> {k.kaynak} ekranında düzenlenir</small>}
              </span>
              <Dugme className="tc-katman-yalniz" onClick={() => { degisti(yalnizBu(k.anahtar)); }} aria-label={`Yalnız ${k.ad}`}>Yalnız bu</Dugme>
              <Dugme
                simge="eye" className="tc-katman-goz" aria-pressed={acik}
                aria-label={acik ? `${k.ad} gizle` : `${k.ad} göster`}
                onClick={() => { degisti(degistir(gorunum, katmanlar, k.anahtar)); }}
              />
            </li>
          );
        })}
      </ul>
      {katmanlar.length === 0 && <p className="tc-katman-not">Bu dosyada henüz katman yok.</p>}
      {eylemler && <div className="tc-katman-eylem">{eylemler}</div>}
      {not && <p className="tc-katman-not">{not}</p>}
    </section>
  );
}
