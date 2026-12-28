import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

// Depoda açık raf (5454). Raf adrestedir (?raf=<id>): tarayıcının geri tuşu ayrıntıdan bütün raflara döner, bağlantı aynı rafı açar.
// Bölme ve göz yalnız ekrandadır. Adresteki raf gösterilen raflar arasında değilse seçim yoktur ve bütün raflar görünür.
export interface DepoSecimi {
  rafId: number;
  bolme: number;
  kat: number | null;
  goz: number | null;
}

// Ayrıntısından dönülen raf ve bütün raflardan açılırken ekrandaki üst kenarı (px); oradan açılmadıysa null.
export interface DonulenRaf { rafId: number; ust: number | null }

interface DepoSecimiDurumu {
  secim: DepoSecimi | null;
  // Seçimi yazar; null bütün raflara döner. yol verilirse o sayfaya geçerek açar (haritadan depoya).
  sec: (s: DepoSecimi | null, yol?: string) => void;
  // En son açık olan raf: bütün raflara dönünce liste aynı yerde kalır, odak ona gelir.
  donulen: DonulenRaf | null;
}

// Rafın bütün raflar listesindeki düğmesi.
export const rafDugmesi = (rafId: number): HTMLElement | null => document.querySelector<HTMLElement>(`[data-raf="${String(rafId)}"]`);

const rafNo = (m: string | null): number | null => (m !== null && /^[1-9][0-9]{0,8}$/.test(m) ? Number(m) : null);

export function useDepoSecimi(raflar: readonly { id: number }[]): DepoSecimiDurumu {
  const konum = useLocation();
  const git = useNavigate();
  const [yer, yerYaz] = useState<DepoSecimi | null>(null);
  const adresteki = rafNo(new URLSearchParams(konum.search).get('raf'));
  const rafId = adresteki !== null && raflar.some((r) => r.id === adresteki) ? adresteki : null;
  const secim = rafId === null ? null : yer?.rafId === rafId ? yer : { rafId, bolme: 1, kat: null, goz: null };
  const donulen = useRef<DonulenRaf | null>(null);
  useEffect(() => { if (rafId !== null && donulen.current?.rafId !== rafId) donulen.current = { rafId, ust: null }; }, [rafId]);
  const sec = useCallback((s: DepoSecimi | null, yol?: string) => {
    yerYaz(s);
    if (s && rafId === null) donulen.current = { rafId: s.rafId, ust: rafDugmesi(s.rafId)?.getBoundingClientRect().top ?? null };
    const pathname = yol ?? konum.pathname;
    if (pathname === konum.pathname && (s?.rafId ?? null) === adresteki) return;
    const p = new URLSearchParams(konum.search);
    p.delete('salon');
    if (s) p.set('raf', String(s.rafId)); else p.delete('raf');
    // Bütün raflardan rafa girmek geri tuşuna bir adım ekler; raftan rafa geçmek eklemez.
    void git({ pathname, search: p.toString() }, { replace: pathname === konum.pathname && adresteki !== null });
  }, [adresteki, rafId, git, konum.pathname, konum.search]);
  return { secim, sec, donulen: secim === null ? donulen.current : null };
}
