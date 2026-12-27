import { useCallback, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import type { PanelAyari } from './panel-ayari.ts';

const ICERIK = 'main.tc-kabuk-icerik';
const KENAR = 8;
const PAY = 16;
const ADIM = 24;
const SERIT_BOY = 44;
const OLCUM_ARASI_MS = 250;
export type Yer = NonNullable<PanelAyari['yer']>;

// Kutu ekranın dışında kalmaz: pencere küçülünce ya da başka ekrana geçince içeri çekilir.
export function iceriCek(yer: Yer, kutu: { en: number; boy: number }, ekran: { en: number; boy: number }): Yer {
  const sinirla = (n: number, enCok: number) => Math.max(KENAR, Math.min(Math.max(KENAR, enCok - KENAR), n));
  return { sol: Math.round(sinirla(yer.sol, ekran.en - kutu.en)), alt: Math.round(sinirla(yer.alt, ekran.boy - kutu.boy)) };
}

const altaYapisikMi = (el: Element): boolean => {
  const s = getComputedStyle(el);
  return s.position === 'fixed' || (s.position === 'sticky' && s.bottom !== 'auto');
};

// Sayfanın altına yapışan çubuk ("Kaydet") örtülmez: varsa üst kenarı döner. Çubuk en alttan biraz yukarıda da durabilir (sipariş
// formu); bu yüzden şerit boyunca bakılır.
function altCubukUstu(icerik: Element, sol: number, en: number): number | null {
  if (typeof document.elementsFromPoint !== 'function') return null;
  const alt = icerik.getBoundingClientRect().bottom;
  let ust: number | null = null;
  const noktalar = [sol + 4, sol + en / 2, sol + en].flatMap((x) => [0, SERIT_BOY / 2, SERIT_BOY].map((y) => [Math.min(x, window.innerWidth - 2), alt - PAY - y] as const));
  for (const [x, y] of noktalar) {
    for (const oge of document.elementsFromPoint(x, y)) {
      for (let el: Element | null = oge; el !== null && el !== icerik && icerik.contains(el); el = el.parentElement) {
        const r = el.getBoundingClientRect();
        if (altaYapisikMi(el) && r.height < window.innerHeight / 3) ust = Math.min(ust ?? r.top, r.top);
      }
    }
  }
  return ust;
}

function varsayilanYer(en: number): Yer {
  const icerik = document.querySelector(ICERIK);
  if (icerik === null) return { sol: PAY, alt: PAY };
  const r = icerik.getBoundingClientRect();
  const ust = altCubukUstu(icerik, r.left + PAY, en);
  return { sol: r.left + PAY, alt: window.innerHeight - (ust === null ? r.bottom - PAY : ust - KENAR) };
}

// Şerit kayan sayfanın son satırını örtmesin: içerik kayıyorsa sonuna şerit boyu kadar boşluk eklenir (widget.css).
function altlikKur(icerik: HTMLElement, acik: boolean): void {
  const boy = icerik.hasAttribute('data-widget-altligi') ? parseFloat(getComputedStyle(icerik, '::after').height) || 0 : 0;
  icerik.toggleAttribute('data-widget-altligi', acik && icerik.scrollHeight - boy > icerik.clientHeight + 1);
}

// Kutunun yerini tasarım değişkeniyle yazar. sabit: yer css'indir (telefon). altlik: kapalı şerit ekranda.
export function useYer(kutu: RefObject<HTMLElement | null>, { yer, yerYaz, sabit, altlik, iz }: {
  yer: Yer | null; yerYaz: (y: Yer) => void; sabit: boolean; altlik: boolean;
  // Değişince yeniden ölçülür (sayfa, açık ya da kapalı).
  iz: string;
}) {
  const [suruklenen, suruklenenYaz] = useState<Yer | null>(null);
  const tut = useRef<{ dx: number; dy: number } | null>(null);
  const istenen = suruklenen ?? yer;

  const yerlestir = useCallback(() => {
    const el = kutu.current;
    if (el === null || sabit) return;
    const { width: en, height: boy } = el.getBoundingClientRect();
    const son = iceriCek(istenen ?? varsayilanYer(en), { en, boy }, { en: window.innerWidth, boy: window.innerHeight });
    el.style.setProperty('--tc-wg-sol', `${String(son.sol)}px`);
    el.style.setProperty('--tc-wg-alt', `${String(son.alt)}px`);
  }, [kutu, istenen, sabit]);

  useLayoutEffect(() => {
    yerlestir();
    const icerik = document.querySelector<HTMLElement>(ICERIK);
    if (icerik !== null) altlikKur(icerik, altlik);
    let bekleyen: number | undefined;
    const sonra = () => {
      bekleyen ??= window.setTimeout(() => {
        bekleyen = undefined;
        yerlestir();
        if (icerik !== null) altlikKur(icerik, altlik);
      }, OLCUM_ARASI_MS);
    };
    window.addEventListener('resize', yerlestir);
    const boyut = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(sonra);
    if (kutu.current !== null) boyut?.observe(kutu.current);
    if (icerik !== null) boyut?.observe(icerik);
    // Alt çubuk sayfa açıldıktan sonra da gelir (form açılınca, kayıt değişince).
    const degisim = new MutationObserver(sonra);
    if (icerik !== null) degisim.observe(icerik, { childList: true, subtree: true });
    // Sayfanın sonunda çubuk kendi yerine yükselir, altında şeride yer açılır.
    icerik?.addEventListener('scroll', sonra, { passive: true });
    return () => {
      window.clearTimeout(bekleyen);
      window.removeEventListener('resize', yerlestir);
      icerik?.removeEventListener('scroll', sonra);
      boyut?.disconnect();
      degisim.disconnect();
      icerik?.removeAttribute('data-widget-altligi');
    };
  }, [kutu, yerlestir, altlik, iz]);

  const olc = (sol: number, alt: number): Yer => {
    const r = kutu.current?.getBoundingClientRect();
    return iceriCek({ sol, alt }, { en: r?.width ?? 0, boy: r?.height ?? 0 }, { en: window.innerWidth, boy: window.innerHeight });
  };
  const tutamak = {
    onPointerDown: (o: PointerEvent<HTMLElement>) => {
      const r = kutu.current?.getBoundingClientRect();
      if (sabit || o.button !== 0 || r === undefined || (o.target as Element).closest('a, button:not([data-tutamak])') !== null) return;
      tut.current = { dx: o.clientX - r.left, dy: r.bottom - o.clientY };
      o.currentTarget.setPointerCapture(o.pointerId);
    },
    onPointerMove: (o: PointerEvent<HTMLElement>) => {
      if (tut.current !== null) suruklenenYaz(olc(o.clientX - tut.current.dx, window.innerHeight - o.clientY - tut.current.dy));
    },
    onPointerUp: () => {
      if (tut.current !== null && suruklenen !== null) yerYaz(suruklenen);
      tut.current = null;
      suruklenenYaz(null);
    },
    onPointerCancel: () => { tut.current = null; suruklenenYaz(null); },
  };
  const tus = (o: KeyboardEvent) => {
    const yon = { ArrowLeft: [-ADIM, 0], ArrowRight: [ADIM, 0], ArrowUp: [0, ADIM], ArrowDown: [0, -ADIM] }[o.key];
    const r = kutu.current?.getBoundingClientRect();
    if (yon === undefined || r === undefined || sabit) return;
    o.preventDefault();
    yerYaz(olc(r.left + (yon[0] ?? 0), window.innerHeight - r.bottom + (yon[1] ?? 0)));
  };
  return { tutamak, tus };
}
