import { useEffect, useId, useLayoutEffect, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Alan } from './Alan.tsx';
import { Simge } from './Simge.tsx';
import { kucuk } from './AramaliSecim.tsx';
import { useAcilirKonum } from './acilir-konum.ts';
import './kayit-secici.css';
import './onerili-girdi.css';

// Listeden seçilen ya da serbest yazılan metin alanı. Tarayıcının `datalist` listesinin yerine: o liste uygulamanın görünümünde değildir,
// kutuyla hizalanmaz ve tarayıcının form geçmişini öneri gibi araya katar. Açılınca bütün öneriler görünür (dolu alanda da), yazdıkça
// süzülür. Ok tuşları gezer, Enter seçer, Escape kapatır. Yalnız listeden seçilecekse `AramaliSecim` kullanılır.
export function OneriliGirdi({ etiket, deger, yaz, oneriler, ipucu, hata, bosMetin = 'Kayıtlı öneri yok; ad yazabilirsiniz.', required, disabled, maxLength, placeholder }: {
  etiket: string;
  deger: string;
  yaz: (metin: string) => void;
  oneriler: readonly string[];
  ipucu?: string;
  hata?: string;
  // Hiç öneri yokken (okunuyor, okunamadı) listede yazan.
  bosMetin?: string;
  required?: boolean;
  disabled?: boolean;
  maxLength?: number;
  placeholder?: string;
}) {
  const [acik, acikYaz] = useState(false);
  const [suzuluyor, suzuluyorYaz] = useState(false);
  // -1: hiçbiri; Enter yazılan metni olduğu gibi bırakır.
  const [etkin, etkinYaz] = useState(-1);
  const { capa, katman } = useAcilirKonum<HTMLDivElement, HTMLDivElement>(acik);
  const kimlik = `${useId()}-oneri`;

  useLayoutEffect(() => {
    const c = capa.current;
    const k = katman.current;
    if (!acik || !c || !k) return undefined;
    const enYaz = () => { k.style.setProperty('--tc-oneri-eni', `${String(c.offsetWidth)}px`); };
    enYaz();
    window.addEventListener('resize', enYaz);
    return () => { window.removeEventListener('resize', enYaz); };
  }, [acik, capa, katman]);
  useEffect(() => {
    if (acik && etkin >= 0) document.getElementById(`${kimlik}-${etkin}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [acik, etkin, kimlik]);

  const aranan = kucuk(deger.trim());
  const liste = suzuluyor && aranan !== '' ? oneriler.filter((o) => kucuk(o).includes(aranan)) : oneriler;
  // Telefonda ekran klavyesi alt yarıyı kapatır: alan yukarı alınır, liste klavyenin üstünde kalır.
  const yukariAl = () => {
    if (typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 767px)').matches) capa.current?.closest('.tc-alan')?.scrollIntoView({ block: 'start' });
  };
  const ac = () => { yukariAl(); suzuluyorYaz(false); etkinYaz(oneriler.indexOf(deger)); acikYaz(true); };
  const kapat = () => { acikYaz(false); etkinYaz(-1); };
  const sec = (o: string) => { kapat(); if (o !== deger) yaz(o); };

  const tusla = (o: KeyboardEvent<HTMLInputElement>) => {
    if (o.key === 'ArrowDown' || o.key === 'ArrowUp') {
      o.preventDefault();
      if (!acik) { ac(); return; }
      etkinYaz((e) => (o.key === 'ArrowDown' ? Math.min(e + 1, liste.length - 1) : Math.max(e - 1, 0)));
    } else if (o.key === 'Enter' && acik) {
      // Liste açıkken Enter listeyi bitirir; formu göndermez.
      o.preventDefault();
      const s = liste[etkin];
      if (s === undefined) kapat(); else sec(s);
    } else if (o.key === 'Escape' && acik) {
      o.preventDefault();
      kapat();
    }
  };

  return (
    <Alan etiket={etiket} ipucu={ipucu} hata={hata} zorunlu={required}>
      {(b) => (
        <div className="tc-oneri" ref={capa}>
          <input
            {...b} className="tc-alan-kutu" type="text" role="combobox" autoComplete="off" aria-autocomplete="list" aria-expanded={acik}
            aria-controls={acik ? kimlik : undefined} aria-activedescendant={acik && liste[etkin] !== undefined ? `${kimlik}-${etkin}` : undefined}
            value={deger} required={required} disabled={disabled} maxLength={maxLength} placeholder={placeholder}
            onChange={(o) => { yaz(o.target.value); suzuluyorYaz(true); etkinYaz(-1); acikYaz(true); }}
            onClick={() => { if (!acik) ac(); else if (!suzuluyor) kapat(); }}
            onBlur={kapat} onKeyDown={tusla}
          />
          <span className="tc-oneri-ok" aria-hidden="true"><Simge ad="chev-right" boyut="k" /></span>
          {acik && createPortal(
            // Basmak odağı alandan almaz; yoksa liste seçimden önce kapanır.
            <div ref={katman} className="tc-ksecici-acilir tc-acilir-katman tc-oneri-acilir" onMouseDown={(o) => o.preventDefault()}>
              <ul id={kimlik} role="listbox" aria-label={etiket} className="tc-ksecici-liste">
                {liste.map((o, sira) => (
                  <li
                    key={o} id={`${kimlik}-${sira}`} role="option" aria-selected={o === deger} className="tc-ksecici-secenek" data-etkin={sira === etkin}
                    onClick={() => sec(o)} onMouseEnter={() => etkinYaz(sira)}
                  >
                    <span>{o}</span>{o === deger && <Simge ad="check" boyut="k" />}
                  </li>
                ))}
              </ul>
              {liste.length === 0 && <p className="tc-ksecici-ipucu" role="status">{oneriler.length === 0 ? bosMetin : 'Listede yok; yazdığınız ad kullanılır.'}</p>}
            </div>,
            document.body,
          )}
        </div>
      )}
    </Alan>
  );
}
