import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Dugme, Simge } from '../../../../ortak/arayuz/index.ts';
import { useKatman } from '../../../../ortak/arayuz/katman.ts';
import * as K from '../kurallar/index.ts';
import { FASETLER } from '../sabitler/index.ts';
import type { KuralBaglami } from '../kurallar/index.ts';
import type { KartKaydi } from '../tipler.ts';
import { fasetDegerleri, type FiltreSecimi } from './liste.ts';
import { Suzgecler } from './Suzgecler.tsx';

// 3840 a: süzgeçler listenin üstündedir. Sık kullanılan altısı kendi düğmesinde, kalanı "Diğer" altında; telefonda tek düğme.
// Seçim anında uygulanır (sol kutudaki gibi); sayılar ve faset kuralı Suzgecler'in kendisidir.
export const ANA_FASETLER = ['tur', 'aile', 'kalite', 'form', 'onay', 'ted'] as const;
const TELEFON = '(max-width: 719px)';

function useTelefon(): boolean {
  const [dar, darYaz] = useState(() => window.matchMedia?.(TELEFON).matches ?? false);
  useEffect(() => {
    const m = window.matchMedia?.(TELEFON);
    if (!m) return undefined;
    const dinle = () => darYaz(m.matches);
    m.addEventListener('change', dinle);
    return () => m.removeEventListener('change', dinle);
  }, []);
  return dar;
}

function SuzgecAcilir({ etiket, sayi, simge, children }: { etiket: string; sayi: number; simge?: boolean; children: ReactNode }) {
  const [acik, acikYaz] = useState(false);
  const kap = useRef<HTMLDivElement>(null);
  const kutu = useKatman<HTMLDivElement>(acik, () => acikYaz(false));
  useEffect(() => {
    if (!acik) return undefined;
    const disari = (o: Event) => { if (!kap.current?.contains(o.target as Node | null)) acikYaz(false); };
    document.addEventListener('pointerdown', disari);
    return () => document.removeEventListener('pointerdown', disari);
  }, [acik]);
  return (
    <div className="tc-mk-suz" ref={kap}>
      <Dugme
        className="tc-mk-suz-dugme" simge={simge ? 'search' : undefined} aria-haspopup="dialog" aria-expanded={acik}
        data-secili={sayi > 0 ? '' : undefined} onClick={() => acikYaz((a) => !a)}
      >
        {etiket}
        {sayi > 0 && <span className="tc-mk-suz-sayi" aria-label={`${sayi} seçili`}>{sayi}</span>}
        <span className="tc-mk-suz-ok" aria-hidden="true"><Simge ad="chev-right" boyut="k" /></span>
      </Dugme>
      {acik && <div ref={kutu} className="tc-mk-suz-panel" role="dialog" aria-label={`${etiket} süzgeci`}>{children}</div>}
    </div>
  );
}

interface Ozellikler {
  liste: readonly KartKaydi[];
  sec: FiltreSecimi;
  degistir: (sec: FiltreSecimi) => void;
  b: KuralBaglami;
}

export function UstSuzgecler({ liste, sec, degistir, b }: Ozellikler) {
  const telefon = useTelefon();
  const say = K.fasetSayilari(liste, sec, b);
  const secili = (k: string) => fasetDegerleri(sec, k).length + (k === 'form' && sec.olcu ? Object.keys(sec.olcu).length : 0);
  const fasetler = (FASETLER as readonly { k: string; ad: string }[]).filter((f) => (say[f.k] ?? []).length > 0);
  const ana = fasetler.filter((f) => (ANA_FASETLER as readonly string[]).includes(f.k));
  const diger = fasetler.filter((f) => !(ANA_FASETLER as readonly string[]).includes(f.k));
  const ortak = { liste, sec, degistir, b };
  if (telefon) {
    return (
      <div className="tc-mk-suzler" role="group" aria-label="Süzgeçler">
        <SuzgecAcilir etiket="Süzgeçler" simge sayi={K.filtreEtiketleri(sec, b).length}><Suzgecler {...ortak} /></SuzgecAcilir>
      </div>
    );
  }
  const digerSayi = diger.reduce((n, f) => n + secili(f.k), 0);
  return (
    <div className="tc-mk-suzler" role="group" aria-label="Süzgeçler">
      {ana.map((f) => (
        <SuzgecAcilir key={f.k} etiket={f.ad} sayi={secili(f.k)}><Suzgecler {...ortak} anahtarlar={[f.k]} /></SuzgecAcilir>
      ))}
      {diger.length > 0 && (
        <SuzgecAcilir etiket={`Diğer (${diger.length})`} sayi={digerSayi}><Suzgecler {...ortak} anahtarlar={diger.map((f) => f.k)} /></SuzgecAcilir>
      )}
    </div>
  );
}
