import { createContext, useContext, type MouseEvent } from 'react';
import { useNavigate } from 'react-router-dom';

// Okut penceresi kabuktadır, adres değişince kendiliğinden kapanmaz. Pencerenin içinden başka ekrana giden düğme onu da kapatır; yoksa
// gidilen ekran pencerenin arkasında kalır ve düğme çalışmamış görünür. Pencerenin dışında yalnız gider. Bağlantılar (Link) için
// ayrı iş gerekmez: pencere, içinde tıklanan bağlantıda kendini kapatır (ust-eylem.tsx).
export const OkutPenceresiniKapat = createContext<() => void>(() => undefined);
export function usePaneldenGit(): (adres: string) => void {
  const kapat = useContext(OkutPenceresiniKapat);
  const git = useNavigate();
  return (adres) => { kapat(); void git(adres); };
}
// Yeni sekmede açılan bağlantı bu sekmeyi değiştirmez; pencere açık kalır.
export const ayniSekmede = (e: MouseEvent): boolean => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
// Tıklama uygulama içi bir bağlantıyla başka adrese gitti mi: Link gidince tarayıcının kendi gidişini durdurur; indirme ve yeni sekme durdurmaz.
// Sayfa içi bağlantı (#alan, form hata özeti) kimseyi başka ekrana götürmez; pencere açık kalır.
export const baglantiylaGidildi = (e: MouseEvent): boolean => e.defaultPrevented && e.target instanceof Element && e.target.closest('a[href]:not([href^="#"])') !== null;
