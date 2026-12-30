import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Dugme, Simge } from '../../ortak/arayuz/index.ts';
import './filtre-dugmesi.css';

export interface PanelCipi { anahtar: string; baslik: string; kaldir: () => void }

// Üretim Emirleri'nin listelerinde tek "Filtre" düğmesi: seçim hemen listeye uygulanır, panel açık kalır. Seçilenler düğmenin yanında çiptir.
export function SuzgecPaneli({ cipler, temizle, acildi, children }: { cipler: readonly PanelCipi[]; temizle: () => void; acildi?: () => void; children: ReactNode }) {
  const [acik, acikYaz] = useState(false);
  const kok = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const kimlik = useId();
  // Düğme satırın sonunda ya da alt satırda olabilir; panel araç satırının enine sığar ve sağından taşmaz.
  useLayoutEffect(() => {
    if (!acik) return undefined;
    const yerlestir = () => {
      const [k, p, arac] = [kok.current, panel.current, kok.current?.closest('.tc-tablo-arac')];
      if (!k || !p || !arac) return;
      const [a, d] = [arac.getBoundingClientRect(), k.getBoundingClientRect()];
      p.style.maxInlineSize = `${String(a.width)}px`;
      p.style.insetInlineStart = `${String(Math.min(0, a.right - d.left - p.offsetWidth))}px`;
    };
    yerlestir();
    window.addEventListener('resize', yerlestir);
    return () => { window.removeEventListener('resize', yerlestir); };
  }, [acik, cipler.length]);
  useEffect(() => {
    if (!acik) return undefined;
    const kapat = () => { acikYaz(false); };
    const dis = (o: Event) => { if (kok.current && !kok.current.contains(o.target as Node)) kapat(); };
    const tus = (o: KeyboardEvent) => { if (o.key === 'Escape') { kapat(); kok.current?.querySelector('button')?.focus(); } };
    document.addEventListener('pointerdown', dis);
    document.addEventListener('keydown', tus);
    return () => { document.removeEventListener('pointerdown', dis); document.removeEventListener('keydown', tus); };
  }, [acik]);
  return (
    <div className="tc-ef" ref={kok}>
      <Dugme simge="suzgec" aria-expanded={acik} aria-controls={kimlik} onClick={() => { if (!acik) acildi?.(); acikYaz(!acik); }}>{cipler.length > 0 ? `Filtre (${String(cipler.length)})` : 'Filtre'}</Dugme>
      {acik && (
        <div className="tc-ef-panel" ref={panel} id={kimlik} role="group" aria-label="Filtre">
          {children}
          <div className="tc-ef-alt">
            <Dugme simge="x" disabled={cipler.length === 0} onClick={temizle}>Tümünü temizle</Dugme>
            <Dugme tur="birincil" onClick={() => { acikYaz(false); }}>Kapat</Dugme>
          </div>
        </div>
      )}
      {cipler.map((c) => (
        <button key={c.anahtar} type="button" className="tc-tablo-suzgec-cip" aria-label={`${c.baslik} süzgecini kaldır`} onClick={c.kaldir}>
          <span>{c.baslik}</span><Simge ad="x" boyut="k" />
        </button>
      ))}
    </div>
  );
}
