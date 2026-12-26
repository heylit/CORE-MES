import { useCallback, useEffect, useRef, useSyncExternalStore, type ReactNode } from 'react';
import { AramaKutusu, Dugme, Menu, Pencere, Simge, type MenuOgesi } from '../../../../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../../../../ortak/tasarim/simgeler.ts';
import type { PlanlamaEkranOzellikleri } from '../../gorunumler.ts';
import { PlanDurumu } from './PlanDurumu.tsx';
import './sayfa.css';

// Yeni düzenin sayfa kalıbı (5121): veriden önce iki satır (başlık ve planın durumu; süzgeçler ve arama), altında liste. Süzgeci olmayan
// görünümde ikinci satır yoktur. Ayrıntı geniş
// ekranda sağdaki yapışkan paneldedir, darda pencerede açılır.
export type Ton = 'hata' | 'uyari' | 'tamam' | 'yok';
export interface SuzgecCipi<K extends string> { k: K; ad: string; n: number; ton?: Ton; ek?: string }

// Panel bu genişlikten itibaren listenin yanına sığar; altında tablo okunmaz kalırdı.
const PANEL_GENISLIGI = '(min-width: 1100px)';
const sorgu = (genislik: string): MediaQueryList | null => (typeof window.matchMedia === 'function' ? window.matchMedia(genislik) : null);
export function useGenis(genislik: string): boolean {
  const abone = useCallback((degisti: () => void): (() => void) => { const m = sorgu(genislik); m?.addEventListener('change', degisti); return () => { m?.removeEventListener('change', degisti); }; }, [genislik]);
  return useSyncExternalStore(abone, () => sorgu(genislik)?.matches === true);
}

export interface SayfaOzellikleri<K extends string> {
  baslik: string; o: PlanlamaEkranOzellikleri;
  suzgecler?: readonly SuzgecCipi<K>[]; secili?: K | null; sec?: (k: K) => void;
  ara?: string; araYaz?: (s: string) => void; araYeri?: string;
  sag?: ReactNode; diger?: readonly MenuOgesi[];
  // Ayrıntısı açık kaydın adı ve içeriği; açık kayıt yoksa null.
  panel?: { ad: string; icerik: ReactNode } | null; kapat?: () => void;
  children: ReactNode;
}

export function Sayfa<K extends string>({ baslik, o, suzgecler = [], secili = null, sec, ara = '', araYaz, araYeri = '', sag, diger = [], panel = null, kapat: kapatHam, children }: SayfaOzellikleri<K>) {
  const genis = useGenis(PANEL_GENISLIGI); const govde = useRef<HTMLDivElement>(null); const acik = panel !== null;
  // Dar ekranda süzgeçler yana kayar; seçili olan görünür yerde durur.
  const suzgecKutusu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const k = suzgecKutusu.current, b = k?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (k && b) k.scrollLeft = b.offsetLeft - k.offsetLeft - (k.clientWidth - b.offsetWidth) / 2;
  }, [secili]);
  // Kapanınca odak ayrıntısı açık olan kayda döner; pencere bunu kendisi yapar.
  const kapat = useCallback((): void => {
    const kayit = govde.current?.querySelector<HTMLElement>('[data-acik] button, button[data-acik]');
    kapatHam?.(); kayit?.focus();
  }, [kapatHam]);
  useEffect(() => {
    if (!acik || !genis) return undefined;
    // Açık menü ya da pencere Esc'i kendisi kullanır (defaultPrevented).
    const f = (e: KeyboardEvent): void => { if (e.key === 'Escape' && !e.defaultPrevented) kapat(); };
    document.addEventListener('keydown', f);
    return () => { document.removeEventListener('keydown', f); };
  }, [acik, genis, kapat]);
  return (
    <div className="tc-yp" data-panel={acik && genis ? '' : undefined}>
      <header className="tc-yp-ust">
        <h1>{baslik}</h1>
        <PlanDurumu o={o} />
        <div className="tc-yp-sag">{sag}<Menu etiket="Diğer işlemler" ogeler={diger} /></div>
      </header>
      {suzgecler.length > 0 && <div className="tc-yp-suz">
        <div role="group" aria-label="Süzgeç" ref={suzgecKutusu} className="tc-yp-cipler">
          {suzgecler.map((s) => (
            <button key={s.k} type="button" aria-pressed={s.k === secili} data-ton={s.n > 0 ? s.ton : undefined} onClick={() => { sec?.(s.k); }}>
              {s.ad} <b>{s.n}</b>{s.ek !== undefined && <em> {s.ek}</em>}
            </button>
          ))}
        </div>
        <AramaKutusu className="tc-yp-ara" etiket={araYeri} deger={ara} degistir={(s) => { araYaz?.(s); }} />
      </div>}
      <div className="tc-yp-govde" ref={govde}>
        <div className="tc-yp-ana">{children}</div>
        {panel !== null && genis && (
          <aside className="tc-yp-panel" aria-label={panel.ad}>
            <div className="tc-yp-panel-ust"><h2>{panel.ad}</h2><button type="button" aria-label="Kapat" onClick={kapat}><Simge ad="x" /></button></div>
            {panel.icerik}
          </aside>
        )}
      </div>
      {panel !== null && !genis && <Pencere acik kapat={kapat} baslik={panel.ad} tur="yan"><div className="tc-yp-panel-ic">{panel.icerik}</div></Pencere>}
    </div>
  );
}

export function Hal({ ton, children }: { ton: Ton; children: ReactNode }) { return <span className="tc-yp-hal" data-ton={ton}>{children}</span>; }
// Sayıyı yanlış okutabilecek eksik okuma: simgeli ve uyarı renginde.
export function Uyari({ children, yenile }: { children: ReactNode; yenile?: () => void }) {
  return <div className="tc-yp-uyari"><p role="status"><Simge ad="alert" boyut="k" /><span>{children}</span></p>{yenile !== undefined && <Dugme onClick={yenile}>Yeniden dene</Dugme>}</div>;
}
export function Gecis<K extends string>({ etiket, l, secili, sec }: { etiket: string; l: readonly (readonly [K, string, SimgeAdi])[]; secili: K; sec: (k: K) => void }) {
  return (
    <div className="tc-yp-gecis" role="group" aria-label={etiket}>
      {l.map(([k, ad, simge]) => <button key={k} type="button" aria-pressed={k === secili} onClick={() => { sec(k); }}><Simge ad={simge} boyut="k" />{ad}</button>)}
    </div>
  );
}
export function Bilgi({ l }: { l: readonly (readonly [string, ReactNode])[] }) {
  return <dl className="tc-yp-bilgi">{l.map(([ad, deger]) => <div key={ad}><dt>{ad}</dt><dd>{deger}</dd></div>)}</dl>;
}
