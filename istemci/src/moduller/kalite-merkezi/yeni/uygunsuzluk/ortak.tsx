import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { KayitHatasi, Pencere, useBildirim, YaziSorusu } from '../../../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../../../ortak/veri/api.ts';
import { useTekYazim } from '../is-akisi.tsx';

export const Iki = ({ ust, alt }: { ust: ReactNode; alt?: ReactNode }) => <span className="tc-km-u-iki"><span>{ust}</span>{alt ? <small>{alt}</small> : null}</span>;

export function Bolum({ baslik, no, etkin, alt, children }: { baslik: string; no?: string | undefined; etkin?: boolean; alt?: ReactNode; children: ReactNode }) {
  return (
    <section className="tc-km-u-bolum" data-etkin={etkin || undefined} aria-label={no ? `${baslik} ${no}` : baslik}>
      <header><h3>{baslik}{no && <span className="mono tc-km-soluk"> {no}</span>}</h3>{alt}</header>
      {children}
    </section>
  );
}

// Kaydedilmeyen yazı varken Esc, çarpı, perde ve "Kapat" aynı soruyu sorar. Her adım kendi yazısını bildirir: birini kaydetmek öbürünün
// yazısını kaydedilmiş saymaz.
interface Baglam { yaz: (ad: string, dolu: boolean) => void; duruyor: { current: boolean } }
const YaziBaglami = createContext<Baglam>({ yaz: () => undefined, duruyor: { current: true } });
export function useYazili(dolu: boolean): void {
  const ad = useId();
  const { yaz } = useContext(YaziBaglami);
  useEffect(() => { yaz(ad, dolu); return () => { yaz(ad, false); }; }, [ad, dolu, yaz]);
}

export type Sor = (yap: () => void) => void;
export function SoruluPencere({ kapat, alt, children, ...geri }: Omit<ComponentProps<typeof Pencere>, 'alt' | 'yaziSorusu' | 'degisti' | 'children'> & { alt: (sor: Sor) => ReactNode; children: ReactNode | ((sor: Sor) => ReactNode) }) {
  const [yazili, yaziliYaz] = useState<ReadonlySet<string>>(new Set());
  const [bekleyen, bekleyenYaz] = useState<(() => void) | null>(null);
  const yaz = useCallback((ad: string, dolu: boolean) => {
    yaziliYaz((o) => { if (o.has(ad) === dolu) return o; const y = new Set(o); if (dolu) y.add(ad); else y.delete(ad); return y; });
  }, []);
  const duruyor = useRef(true);
  useEffect(() => { duruyor.current = true; return () => { duruyor.current = false; }; }, []);
  const baglam = useMemo(() => ({ yaz, duruyor }), [yaz]);
  const sor: Sor = (yap) => { if (yazili.size > 0) bekleyenYaz(() => yap); else yap(); };
  return (
    <>
      <Pencere {...geri} kapat={() => { sor(kapat); }} yaziSorusu={false} alt={alt(sor)}>
        <YaziBaglami.Provider value={baglam}>{typeof children === 'function' ? children(sor) : children}</YaziBaglami.Provider>
      </Pencere>
      {bekleyen && <YaziSorusu don={() => { bekleyenYaz(null); }} cik={() => { bekleyenYaz(null); bekleyen(); }} />}
    </>
  );
}

// Adımın tek yazması: sürerken ikinci dokunuş gitmez, ret iletisi adımın içinde yazar. Kaydı başkası ilerlettiyse adım kalkar; pencere
// açıkken ileti onunla kaybolursa kişi yazdığını kaydoldu sanır, o yüzden bildirimde sürer.
export function useAdimYazimi(yenile?: () => void): { suruyor: boolean; yaz: (is: () => Promise<unknown>) => void; hata: ReactNode } {
  const tek = useTekYazim();
  const [suruyor, suruyorYaz] = useState(false);
  const [ileti, iletiYaz] = useState<string | null>(null);
  const { duruyor } = useContext(YaziBaglami);
  const { bildir } = useBildirim();
  const acik = useRef(true), gosterilen = useRef<string | null>(null);
  gosterilen.current = ileti;
  useEffect(() => {
    acik.current = true;
    return () => {
      acik.current = false;
      const m = gosterilen.current;
      if (m !== null) queueMicrotask(() => { if (duruyor.current && !acik.current) bildir('hata', m); });
    };
  }, []);
  const yaz = (is: () => Promise<unknown>) => {
    if (!tek.al()) return;
    suruyorYaz(true);
    iletiYaz(null);
    void is().catch((e: unknown) => {
      const m = hataIletisi(e, 'Kaydedilemedi. Bağlantıyı kontrol edip yeniden deneyin.');
      if (acik.current) iletiYaz(m); else bildir('hata', m);
    })
      .finally(() => { tek.birak(); if (acik.current) suruyorYaz(false); });
  };
  return { suruyor, yaz, hata: <KayitHatasi ileti={ileti} yenile={yenile && (() => { iletiYaz(null); yenile(); })} /> };
}
