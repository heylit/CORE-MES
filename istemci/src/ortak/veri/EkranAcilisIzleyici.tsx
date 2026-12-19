import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { EN_UZUN_MS, GONDERIM_ARALIGI_MS, gonder, olcuAcik, olcucuKur, onbellegeBagla } from './ekran-acilis.ts';

const olcucu = olcucuKur();
const sonrakiKare = (f: () => void): void => { requestAnimationFrame(() => { setTimeout(f, 0); }); };

// Yönlendiricinin içinde bir kez durur (App): her adres değişiminde ölçü başlar; ölçüler dakikada bir ve sayfa gizlenince gider.
export function EkranAcilisIzleyici() {
  return olcuAcik() ? <Izleyici /> : null;
}

function Izleyici() {
  const istemci = useQueryClient();
  const { pathname } = useLocation();
  useEffect(() => {
    const durdur = onbellegeBagla(olcucu, istemci.getQueryCache(), sonrakiKare);
    const aralik = setInterval(() => { gonder(olcucu); }, GONDERIM_ARALIGI_MS);
    const gizlenince = (): void => { if (document.visibilityState === 'hidden') gonder(olcucu); };
    document.addEventListener('visibilitychange', gizlenince);
    return () => { durdur(); clearInterval(aralik); document.removeEventListener('visibilitychange', gizlenince); };
  }, [istemci]);
  useEffect(() => {
    olcucu.gecis(pathname);
    sonrakiKare(() => { olcucu.kare(); });
    const t = setTimeout(() => { olcucu.zamanAsimi(); }, EN_UZUN_MS);
    return () => { clearTimeout(t); };
  }, [pathname]);
  return null;
}
