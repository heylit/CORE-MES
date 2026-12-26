import { useEffect, useRef } from 'react';
import { Dugme, Simge } from '../../../../ortak/arayuz/index.ts';
import { sayi } from '../cekirdek/bicim.ts';
import { hedefiSifirMi } from './kurallar.ts';
import type { Is } from './tipler.ts';
import './is-kimligi.css';

// Telefonda İşler'den başka işe dokununca tam ekranın üstünde seçilen işin kısa kartı: ekrandaki iş değişmez; Dön ya da Bu işe geç. Altındaki
// kart ve düğmeler ekrandaki işindir; seçilenin adı yazmazsa ikisi karışır.
export function SiraOnizleme({ is, don, gec, sayac }: { is: Is; don: () => void; gec: () => void; sayac: string }) {
  const ad = is.part || is.no;
  const kart = useRef<HTMLElement>(null);
  // Uzun listenin altından seçilince görünüm aşağıda kalır; kart ekranın dışında açılmasın.
  useEffect(() => { kart.current?.scrollIntoView?.({ block: 'start' }); }, [is.id]);
  return (
    <section ref={kart} className="tc-ik tc-ik-onizleme" aria-label={`Önizleme: ${ad}`}>
      <div className="tc-ik-bas">
        <small className="tc-ik-onizleme-not"><Simge ad="eye" boyut="k" /><b>Önizleme</b><span className="tc-ay1-mono">{sayac}</span></small>
        <b className="tc-ik-ad">{ad}</b>
        <span className="tc-ik-ikincil"><span className="tc-ay1-mono">{is.no}</span>{is.op ? <span>{is.op}</span> : null}{is.target > 0 || hedefiSifirMi(is) ? <span>{sayi(is.target)} adet</span> : null}</span>
      </div>
      <div className="tc-ik-onizleme-eylem">
        <Dugme simge="back" onClick={don} aria-label="Ekrandakine dön" title="Ekrandakine dön">Dön</Dugme>
        <Dugme tur="birincil" simge="chev-right" onClick={gec}>Bu işe geç</Dugme>
      </div>
    </section>
  );
}

// Önizleme açıkken alttaki düğmelerin üstünde durur: düğmeler seçilen işe değil ekrandaki işe yazar; adı yazmazsa operatör seçtiği işe saydığını sanır.
// Düğme yokken (biten iş, yetkisiz kişi) alttaki iş akışı yine ekrandaki işindir; adı o zaman da yazar.
export function YazilanIs({ is, yazar }: { is: Is; yazar: boolean }) {
  return (
    <p className="tc-ik-yazilan" role="note">
      <span className="tc-ik-yazilan-ad">{yazar ? 'Düğmeler bu işe yazar' : 'Adımlar bu işin'}: <b>{is.part || is.no}</b></span>
      {is.part || is.op ? <span className="tc-ik-ikincil">{is.part ? <span className="tc-ay1-mono">{is.no}</span> : null}{is.op ? <span>{is.op}</span> : null}</span> : null}
    </p>
  );
}
