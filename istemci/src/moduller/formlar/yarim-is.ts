import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { QueryClient } from '@tanstack/react-query';
import type { SablonIcerigi, SablonTasarimCevabi } from '#paylasilan/sozlesme/formlar.ts';
import { anahtarlar } from './anahtarlar.ts';
import type { KurulanBilgi } from './FormAyari.tsx';

// Kurulan formun ekrandaki hâli. gecmis geri alınacak içeriklerdir, en yenisi sonda.
export interface Kurulan { bilgi: KurulanBilgi; icerik: SablonIcerigi; gecmis: readonly SablonIcerigi[]; grup: string | null; yazi: string }
export interface YarimIs { is: Kurulan; taban: SablonTasarimCevabi | null; kaynak: string }

const GECMIS_EN_COK = 50;
// Aynı kutuya art arda yazılan harfler tek adımda geri alınır (grup).
export function icerikDegis(k: Kurulan, icerik: SablonIcerigi, grup: string | null = null): Kurulan {
  if (icerik === k.icerik) return k;
  const surer = grup !== null && grup === k.grup;
  return { ...k, icerik, grup, gecmis: surer ? k.gecmis : [...k.gecmis.slice(1 - GECMIS_EN_COK), k.icerik] };
}
export function geriAl(k: Kurulan): Kurulan {
  const onceki = k.gecmis.at(-1);
  return onceki === undefined ? k : { ...k, icerik: onceki, gecmis: k.gecmis.slice(0, -1), grup: null };
}

// Sayfadan sorulmadan çıkılırsa (tarayıcının geri düğmesi) yazılanlar sekmede bekler ve form yeniden açılınca döner. Sorgu
// belleğinde durur: oturum kapanınca o da boşalır, sunucuya ya da diske gitmez.
export const yarimOku = (q: QueryClient, id: number | null): YarimIs | undefined => q.getQueryData<YarimIs | null>(anahtarlar.yarim(id)) ?? undefined;
export function yarimYaz(q: QueryClient, id: number | null, y: YarimIs | null): void {
  if (y === null) { q.removeQueries({ queryKey: anahtarlar.yarim(id), exact: true }); return; }
  q.setQueryDefaults(anahtarlar.yarim(id), { gcTime: Infinity });
  q.setQueryData(anahtarlar.yarim(id), y);
}

// Kaydedilmemiş iş varken sayfadaki bağlantıya basınca ya da sekme kapanırken önce sorulur.
export function useCikisSorusu(degisti: boolean) {
  const git = useNavigate();
  const [hedef, hedefYaz] = useState<(() => void) | null>(null);
  const son = useRef(degisti);
  useLayoutEffect(() => { son.current = degisti; });
  useEffect(() => {
    const kapanis = (e: BeforeUnloadEvent) => { if (son.current) e.preventDefault(); };
    const tikla = (e: MouseEvent) => {
      if (!son.current || e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      const bag = e.target instanceof Element ? e.target.closest('a[href]') : null;
      if (!(bag instanceof HTMLAnchorElement) || (bag.target !== '' && bag.target !== '_self') || bag.hasAttribute('download') || bag.origin !== window.location.origin) return;
      e.preventDefault();
      e.stopPropagation();
      const yol = `${bag.pathname}${bag.search}${bag.hash}`;
      hedefYaz(() => () => { void git(yol); });
    };
    window.addEventListener('beforeunload', kapanis);
    document.addEventListener('click', tikla, true);
    return () => { window.removeEventListener('beforeunload', kapanis); document.removeEventListener('click', tikla, true); };
  }, [git]);
  const cik = useCallback((yap: () => void) => { if (son.current) hedefYaz(() => yap); else yap(); }, []);
  return { hedef, vazgec: () => hedefYaz(null), cik };
}
