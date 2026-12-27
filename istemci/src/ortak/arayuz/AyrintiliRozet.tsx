import { useEffect, useState, type MouseEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Rozet, type RozetTonu } from './Rozet.tsx';
import { Simge } from './Simge.tsx';
import { useAcilirKonum } from './acilir-konum.ts';
import { useKatman } from './katman.ts';
import type { SimgeAdi } from '../tasarim/simgeler.ts';
import './ayrintili-rozet.css';

// 4468: uzun durum metni (Logo hatası gibi) satırı ve sayfayı uzatmasın: ekranda kısa rozet, ayrıntı rozete basınca.
// Ayrıntı yoksa düz rozettir. Rozet tablo satırında da durur: basış satırın kendi tıklamasına geçmez.
export interface AyrintiliRozetOzellikleri {
  ton: RozetTonu;
  metin: string;
  // Ayrıntı başlığı (balon); ör. "Logo durumu".
  baslik: string;
  ayrinti?: ReactNode;
  simge?: SimgeAdi;
}

export function AyrintiliRozet({ ton, metin, baslik, ayrinti, simge }: AyrintiliRozetOzellikleri) {
  const [acik, acikYaz] = useState(false);
  const rozet = <Rozet ton={ton}>{simge && <Simge ad={simge} boyut="k" />}{metin}</Rozet>;
  if (ayrinti === undefined || ayrinti === null || ayrinti === '') return <span className="tc-ar">{rozet}</span>;
  const bas = (o: MouseEvent) => { o.stopPropagation(); acikYaz((x) => !x); };
  const kapat = () => { acikYaz(false); };
  const dugme = (capa?: React.Ref<HTMLButtonElement>) => (
    <button ref={capa} type="button" className="tc-ar-dugme" aria-expanded={acik} aria-haspopup="dialog" aria-label={`${metin}. ${baslik}: ayrıntı`} onClick={bas}>
      {rozet}<Simge ad="chev-right" boyut="k" />
    </button>
  );
  return <BalonluDugme dugme={dugme} acik={acik} kapat={kapat} baslik={baslik} ayrinti={ayrinti} />;
}

// Düğme ve altında açılan balon. `odakli: false` üzerine gelince açılan balondur: odağı almaz, Kapat düğmesi yoktur.
export function BalonluDugme({ dugme, acik, kapat, baslik, ayrinti, odakli = true }: {
  dugme: (capa?: React.Ref<HTMLButtonElement>) => ReactNode; acik: boolean; kapat: () => void; baslik: string; ayrinti: ReactNode; odakli?: boolean;
}) {
  const { capa, katman } = useAcilirKonum<HTMLButtonElement, HTMLDivElement>(acik);
  const kutu = useKatman<HTMLDivElement>(acik && odakli, kapat);
  // Dışarı basınca kapanır; rozetin kendisine basış düğmenin işidir (aç / kapat).
  useEffect(() => {
    if (!acik) return undefined;
    const dis = (o: PointerEvent) => {
      const h = o.target as Node;
      if (katman.current?.contains(h) || capa.current?.contains(h)) return;
      kapat();
    };
    document.addEventListener('pointerdown', dis);
    return () => { document.removeEventListener('pointerdown', dis); };
  }, [acik, kapat, katman, capa]);
  const ref = (el: HTMLDivElement | null) => {
    (katman as { current: HTMLDivElement | null }).current = el;
    (kutu as { current: HTMLDivElement | null }).current = el;
  };
  return (
    <span className="tc-ar">
      {dugme(capa)}
      {acik && createPortal(
        <div ref={ref} className="tc-acilir-katman tc-ar-balon" role={odakli ? 'dialog' : 'tooltip'} aria-label={baslik} tabIndex={-1} onClick={(o) => { o.stopPropagation(); }}>
          <div className="tc-ar-balon-ust">
            <strong>{baslik}</strong>
            {odakli && <button type="button" className="tc-ar-kapat" aria-label="Kapat" onClick={kapat}><Simge ad="x" boyut="k" /></button>}
          </div>
          <div className="tc-ar-metin">{ayrinti}</div>
        </div>,
        document.body,
      )}
    </span>
  );
}
