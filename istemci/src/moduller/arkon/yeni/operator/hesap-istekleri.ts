import { useSyncExternalStore } from 'react';

// Terminalin Hesap menüsündeki maddeleri: madde yalnız görünür terminal onu açabiliyorken durur; seçilince görünür terminal açar
// (pencerelerin durumu terminaldedir).
export interface HesapIstegi { kaydet: (ac: () => void) => () => void; ac: () => void; acilabilirMi: () => boolean }
const dinleyiciler = new Set<() => void>();
const bildir = () => { for (const d of dinleyiciler) d(); };
const abone = (d: () => void) => { dinleyiciler.add(d); return () => { dinleyiciler.delete(d); }; };

export function hesapIstegi(): HesapIstegi {
  const acicilar = new Set<() => void>();
  return {
    kaydet: (ac) => { acicilar.add(ac); bildir(); return () => { acicilar.delete(ac); bildir(); }; },
    ac: () => { for (const ac of acicilar) ac(); },
    acilabilirMi: () => acicilar.size > 0,
  };
}
export const useAcilabilir = (i: HesapIstegi): boolean => useSyncExternalStore(abone, i.acilabilirMi);

export const ozetimIstegi = hesapIstegi();
export const analizIstegi = hesapIstegi();
export const uzakModIstegi = hesapIstegi();
