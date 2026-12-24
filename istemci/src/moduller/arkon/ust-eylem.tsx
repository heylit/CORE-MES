import { useEffect } from 'react';
import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';
import { useHesapMaddesiDurumu, type UstEylem, type UstEylemOzellikleri } from '../../ortak/rota/ust-eylemler.ts';
import { analizIstegi, ozetimIstegi, useAcilabilir, uzakModIstegi, type HesapIstegi } from './yeni/operator/hesap-istekleri.ts';
import { vardiyaOzetiIstegi } from './yeni/operator/vardiya-ozeti-istegi.ts';

// Görünür düğmesi yoktur: madde Hesap menüsündedir, terminal onu açamıyorken gizlenir (3298).
function madde(anahtar: string, sira: number, baslik: string, simge: SimgeAdi, istek: HesapIstegi): UstEylem {
  function Eylem({ acmaIstegi = 0 }: UstEylemOzellikleri) {
    const acilabilir = useAcilabilir(istek);
    useHesapMaddesiDurumu(anahtar, !acilabilir);
    useEffect(() => { if (acmaIstegi > 0) istek.ac(); }, [acmaIstegi]);
    return null;
  }
  return { anahtar, sira, islem: 'sayfa.uretim-terminali', yer: 'hesap', hesapMaddesi: { baslik, simge }, dugme: Eylem };
}

export const ustEylemler: readonly UstEylem[] = [
  madde('vardiya-ozeti', 60, 'Vardiya özeti ve devir', 'chart', vardiyaOzetiIstegi),
  madde('terminal-ozetim', 61, 'Özetim', 'user', ozetimIstegi),
  madde('terminal-analiz', 62, 'Analiz', 'gauge', analizIstegi),
  madde('terminal-uzak-mod', 63, 'Uzak mod', 'expand', uzakModIstegi),
];
