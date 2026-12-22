import { createContext, useContext } from 'react';
import { useNavigate } from 'react-router-dom';

// Okut penceresi kabuktadır, adres değişince kendiliğinden kapanmaz. Pencerenin içinden başka ekrana giden düğme onu da kapatır; yoksa
// gidilen ekran pencerenin arkasında kalır ve düğme çalışmamış görünür. Pencerenin dışında yalnız gider.
export const OkutPenceresiniKapat = createContext<() => void>(() => undefined);
export function usePaneldenGit(): (adres: string) => void {
  const kapat = useContext(OkutPenceresiniKapat);
  const git = useNavigate();
  return (adres) => { kapat(); void git(adres); };
}
