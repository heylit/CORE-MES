import { useEffect, useRef } from 'react';
import type { SimgeAdi } from '../tasarim/simgeler.ts';
import { Dugme } from './Dugme.tsx';
import './filtre-cipleri.css';

export interface FiltreCipi<T extends string = string> {
  deger: T;
  baslik: string;
  simge?: SimgeAdi;
}

// Tek seçimli süzgeç çipleri: küçük, kenarsız; seçili çip koyu dolgulu. Tablo araç çubuğu da bunu kullanır.
export function FiltreCipleri<T extends string>({ etiket, secenekler, secili, sec }: {
  etiket: string; secenekler: readonly FiltreCipi<T>[]; secili: T; sec: (deger: T) => void;
}) {
  const kutu = useRef<HTMLDivElement>(null);
  const adlar = secenekler.map((c) => c.baslik).join('|');
  // Telefonda çipler yana kayar: adresle ya da geri tuşuyla gelen seçim ekranın dışında kalmasın. Sayılar sonradan gelip adları uzatınca
  // da yeniden bakılır. Sağdaki soluk bant (iç boşluk) görünen yer değildir. `scrollIntoView` sayfayı da kaydırırdı.
  useEffect(() => {
    const k = kutu.current;
    const c = k?.querySelector('[aria-pressed="true"]');
    if (!k || !c) return;
    const kr = k.getBoundingClientRect();
    const cr = c.getBoundingClientRect();
    const en = kr.width - (parseFloat(getComputedStyle(k).paddingInlineEnd) || 0);
    if (cr.left < kr.left || cr.right > kr.left + en) k.scrollLeft += cr.left - kr.left - (en - cr.width) / 2;
  }, [secili, adlar]);
  return (
    <div ref={kutu} className="tc-tablo-cipler" role="group" aria-label={etiket}>
      {secenekler.map((c) => (
        <Dugme key={c.deger} simge={c.simge} aria-pressed={c.deger === secili} onClick={() => { sec(c.deger); }}>
          {c.baslik}
        </Dugme>
      ))}
    </div>
  );
}
