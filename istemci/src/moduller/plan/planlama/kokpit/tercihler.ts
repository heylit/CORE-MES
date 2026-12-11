import { useState } from 'react';
import { GENEL_ANAHTARI, SATIR_ANAHTARI, satirBoyuCoz, type SatirBoyu } from './yogunluk.ts';

// Kokpit'in bu tarayıcıda saklanan görünüm tercihleri; depo okunamaz ya da yazılamazsa yalnız bu oturumda geçerlidir.
export function useKokpitTercihleri() {
  // Dilim 2 (T4): satır boyu; dokunmatikte hep Rahat. Seçim bu tarayıcıda saklanır (okunamazsa Rahat).
  const dokunmatik = typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  const [satirBoyu, setSatirBoyu] = useState<SatirBoyu>(() => { try { return satirBoyuCoz(localStorage.getItem(SATIR_ANAHTARI), dokunmatik); } catch { return 'rahat'; } });
  // Dilim 3b (F): genel bakış şeridi açık mı (tarayıcıda hatırlanır, Arayüz Z5).
  const [genelAcik, setGenelAcik] = useState<boolean>(() => { try { return localStorage.getItem(GENEL_ANAHTARI) === 'acik'; } catch { return false; } });
  const genelSec = (a: boolean): void => { setGenelAcik(a); try { localStorage.setItem(GENEL_ANAHTARI, a ? 'acik' : 'kapali'); } catch { /* saklanamazsa yalnız bu oturumda */ } };
  const satirBoyuSec = (b: SatirBoyu): void => { setSatirBoyu(b); try { localStorage.setItem(SATIR_ANAHTARI, b); } catch { /* saklanamazsa yalnız bu oturumda */ } };
  return { dokunmatik, satirBoyu, satirBoyuSec, genelAcik, genelSec };
}
