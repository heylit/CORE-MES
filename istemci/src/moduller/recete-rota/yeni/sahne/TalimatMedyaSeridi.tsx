import { useState } from 'react';
import { Dugme, Pencere, Simge } from '../../../../ortak/arayuz/index.ts';
import './talimat-medya-seridi.css';

// 4633: talimat adımının resim ve videosu; terminal (arkon) ve stüdyonun "Operatör ne görecek" penceresi aynı şeridi kullanır.
// Dosya adresi çağırandan gelir: terminal işin ucundan, stüdyo taslağın ucundan okur.
export interface MedyaOgesi { ozet: string; ad: string; tur: 'resim' | 'video' }

// A: maddenin altında küçük resim şeridi; dokununca tam ekran.
export function MedyaSeridi({ ad, medya, adres }: { ad: string; medya: readonly MedyaOgesi[]; adres: (ozet: string) => string }) {
  const [acik, acikYaz] = useState<number | null>(null);
  if (medya.length === 0) return null;
  return (
    <>
      <span className="tc-sh-tm-serit" role="list" aria-label={`${ad} · resim ve video`}>
        {medya.map((m, i) => (
          <span key={m.ozet} role="listitem">
            <button type="button" className="tc-sh-tm-kucuk" data-video={m.tur === 'video' ? '' : undefined}
              aria-label={`${m.tur === 'video' ? 'Video' : 'Resim'} ${String(i + 1)}: ${m.ad} · büyüt`} onClick={() => { acikYaz(i); }}>
              {m.tur === 'video' ? <Simge ad="play" /> : <img src={adres(m.ozet)} alt="" loading="lazy" />}
            </button>
          </span>
        ))}
      </span>
      {acik !== null && <MedyaGoruntuleyici ad={ad} medya={medya} adres={adres} ilk={acik} kapat={() => { acikYaz(null); }} />}
    </>
  );
}

export function MedyaGoruntuleyici({ ad, medya, adres, ilk, kapat }: {
  ad: string; medya: readonly MedyaOgesi[]; adres: (ozet: string) => string; ilk: number; kapat: () => void;
}) {
  const [i, iYaz] = useState(ilk);
  const m = medya[i];
  if (m === undefined) return null;
  return (
    <Pencere acik tur="tam" kapat={kapat} baslik={`${ad} · ${String(i + 1)} / ${String(medya.length)}`}
      alt={(
        <div className="tc-sh-tm-alt">
          <Dugme simge="chev-left" disabled={i === 0} onClick={() => { iYaz(i - 1); }}>Önceki</Dugme>
          <Dugme simge="chev-right" disabled={i === medya.length - 1} onClick={() => { iYaz(i + 1); }}>Sonraki</Dugme>
          <Dugme tur="birincil" simge="x" onClick={kapat}>Kapat</Dugme>
        </div>
      )}>
      <div className="tc-sh-tm-buyuk">
        {m.tur === 'video'
          ? <video key={m.ozet} src={adres(m.ozet)} controls autoPlay muted playsInline aria-label={m.ad} />
          : <img key={m.ozet} src={adres(m.ozet)} alt={m.ad} />}
        <p className="tc-sh-tm-ad">{m.ad}</p>
      </div>
    </Pencere>
  );
}
