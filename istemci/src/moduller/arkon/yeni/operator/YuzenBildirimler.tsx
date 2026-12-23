import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { Simge } from '../../../../ortak/arayuz/index.ts';
import { YUZEN_BILDIRIM_MS, yuzenKimligi, yuzenler, yuzenSureliMi } from './kurallar.ts';
import type { TerminalUyarisi } from './Parcalar.tsx';
import './yuzen-bildirimler.css';

// 4696: işin bildirimleri yerleşimi itmeyen yüzen karttır; hiçbir tuş bildirimle yer değiştirmez. 4749: kart, düğmesi olmayan yerdedir (yuva:
// genişte sayı panelinin alt kenarı, telefonda iş kartının emir satırı); orada tek kartlık yer vardır, gerisi "+n" ile listede açılır. Engel
// kapatılana kadar durur, uyarı kendiliğinden çekilir; ikisi de Bildirimler listesinde ve sayısında kalır. Pencere bağlı kaldığı sürece
// kapatılan bildirim aynı işte yeniden açılmaz; durum kalkıp geri gelirse açılır.

// Pencere açıkken yuva perdenin ardındadır: kart pencerenin üstünde, kabuğun bildirim köşesinde durur (bildirim.css yeri pencereye göre seçer).
const pencereAcikMi = (): boolean => document.querySelector('body > .tc-perde') !== null;
function pencereAboneligi(degisti: () => void): () => void {
  const gozcu = new MutationObserver(degisti);
  gozcu.observe(document.body, { childList: true });
  return () => { gozcu.disconnect(); };
}
// Telefonda sayfa kayınca ya da ekran alçalınca yuva görünmez olur; kart o sürece görünür alanın üstünde durur.
const GORUNUR_ORAN = 0.9;
function useGorunurde(el: HTMLElement | null): boolean {
  const [gorunurde, gorunurdeYaz] = useState(true);
  useEffect(() => {
    gorunurdeYaz(true);
    if (el === null || typeof IntersectionObserver === 'undefined') return undefined;
    const gozcu = new IntersectionObserver((l) => { gorunurdeYaz((l[l.length - 1]?.intersectionRatio ?? 0) >= GORUNUR_ORAN); }, { threshold: [0, GORUNUR_ORAN] });
    gozcu.observe(el);
    return () => { gozcu.disconnect(); };
  }, [el]);
  return gorunurde;
}

export function YuzenBildirimler({ liste, is, ac, yuva, geriAlTusta, gizli = false }: {
  liste: readonly TerminalUyarisi[]; is: string; ac: () => void; geriAlTusta: boolean;
  // Yerin çizilmediği görünümde null olur ve kart bulunduğu düzenin kendi yerinde çizilir.
  yuva: HTMLElement | null;
  // Bildirimler sekmesi açıkken kart çizilmez; süre ve kapatılanlar işlemeye devam eder.
  gizli?: boolean;
}) {
  const pencerede = useSyncExternalStore(pencereAboneligi, pencereAcikMi);
  const yuvaGorunurde = useGorunurde(yuva);
  const [kapatilan, kapatilanYaz] = useState<ReadonlySet<string>>(new Set());
  const sayaclar = useRef(new Map<string, number>());
  const kapat = (kimlik: string) => kapatilanYaz((k) => new Set(k).add(kimlik));
  const duran = liste.map((u) => yuzenKimligi(is, u)).join('\n');
  const acik = yuzenler(liste, { is, kapatilan, geriAlTusta });
  const sureli = acik.filter(yuzenSureliMi).map((u) => yuzenKimligi(is, u)).join('\n');

  useEffect(() => {
    const k = new Set(duran.split('\n'));
    kapatilanYaz((x) => ([...x].every((y) => k.has(y)) ? x : new Set([...x].filter((y) => k.has(y)))));
  }, [duran]);
  // Her bildirimin süresi kendi açılışından sayılır; listeye yenisi girince ötekilerin süresi baştan başlamaz.
  useEffect(() => {
    const k = new Set(sureli === '' ? [] : sureli.split('\n'));
    for (const [y, z] of sayaclar.current) if (!k.has(y)) { window.clearTimeout(z); sayaclar.current.delete(y); }
    for (const y of k) if (!sayaclar.current.has(y)) sayaclar.current.set(y, window.setTimeout(() => { sayaclar.current.delete(y); kapat(y); }, YUZEN_BILDIRIM_MS));
  }, [sureli]);
  useEffect(() => {
    const s = sayaclar.current;
    return () => { for (const z of s.values()) window.clearTimeout(z); s.clear(); };
  }, []);

  const u = acik[0];
  if (gizli || u === undefined) return null;
  const kalan = acik.length - 1;
  const kimlik = yuzenKimligi(is, u);
  const kapa = u.kapat ?? (() => kapat(kimlik));
  const kart = (
    <div className={pencerede ? 'tc-bildirimler tc-ay1-yuzen' : 'tc-ay1-yuzen'} data-yuvada={!pencerede && yuva !== null && yuvaGorunurde ? '' : undefined} role="region" aria-label="Yeni bildirimler">
      <div key={kimlik} className="tc-ay1-yuzen-kart" data-durum={u.ton} data-ileti={u.kapat ? '' : undefined} role={u.ton === 'durdu' ? 'alert' : 'status'} aria-label={u.aria ?? u.metin}>
        <button type="button" className="tc-ay1-yuzen-metin" title={u.metin} onClick={() => { if (!u.kapat) kapat(kimlik); (u.ac ?? ac)(); }}>
          <Simge ad={u.simge} boyut="k" /><span>{u.metin}</span>
        </button>
        {u.eylem ? <button type="button" className="tc-ay1-yuzen-eylem" onClick={() => { kapa(); u.eylem?.yap(); }}>{u.eylem.etiket}</button> : null}
        {kalan > 0 ? <button type="button" className="tc-ay1-yuzen-kalan" data-durum={acik.slice(1).some((x) => x.ton === 'durdu') ? 'durdu' : undefined} onClick={ac} aria-label={`+${String(kalan)} bildirim daha`} title="Bütün bildirimler"><b>+{kalan}</b></button> : null}
        <button type="button" className="tc-ay1-yuzen-kapat" onClick={kapa} aria-label="Bildirimi kapat" title="Kapat"><Simge ad="x" boyut="k" /></button>
      </div>
    </div>
  );
  const yer = pencerede ? document.body : yuvaGorunurde ? yuva : null;
  return yer === null ? kart : createPortal(kart, yer);
}
