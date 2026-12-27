import { useId, useState } from 'react';
import { Simge } from '../arayuz/Simge.tsx';
import { bolumSuresi, dakikaSaniye, type GosterimTanimi } from './tanim.ts';
import './gosterim.css';

export type GosterimSec = (tanim: GosterimTanimi, bolum: number) => void;

function IzleKonusu({ tanim: g, sec }: { tanim: GosterimTanimi; sec: GosterimSec }) {
  const [acik, acikYaz] = useState(false);
  const kimlik = useId();
  return (
    <div className="tc-izle-konu">
      <button type="button" className="tc-izle-hepsi" onClick={() => { sec(g, 0); }}>
        <Simge ad="play" /><span><b>{g.baslik}</b><span>Baştan sona, {dakikaSaniye(g.bolumler.reduce((t, b) => t + bolumSuresi(b), 0))}</span></span>
      </button>
      <button type="button" className="tc-izle-ac" aria-expanded={acik} aria-controls={kimlik} aria-label={`Bölümler: ${g.baslik}`} onClick={() => { acikYaz(!acik); }}>
        <span>Bölümler</span><Simge ad="chev-right" boyut="k" />
      </button>
      <ol id={kimlik} hidden={!acik}>
        {g.bolumler.map((b, i) => (
          <li key={b.baslik}><button type="button" onClick={() => { sec(g, i); }}><span>{i + 1}</span><b>{b.baslik}</b><span>{dakikaSaniye(bolumSuresi(b))}</span></button></li>
        ))}
      </ol>
    </div>
  );
}

// Yardım penceresinin en üstündeki gösterimler. Bölümler kapalı başlar: açık liste öteki gösterimleri pencerenin altına iter, kişi onları
// yok sanır.
export function IzleListesi({ gosterimler, sec }: { gosterimler: readonly GosterimTanimi[]; sec: GosterimSec }) {
  if (gosterimler.length === 0) return null;
  return (
    <section className="tc-rehber-bolum tc-izle" aria-label="İzleyerek öğren">
      <h3 className="tc-rehber-bolum-ad">İzleyerek öğren</h3>
      {gosterimler.map((g) => <IzleKonusu key={g.ad} tanim={g} sec={sec} />)}
    </section>
  );
}
