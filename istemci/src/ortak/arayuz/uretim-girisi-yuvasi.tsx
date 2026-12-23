import { Suspense, type ComponentType, type ReactNode } from 'react';
import { DurumKutusu } from './DurumKutusu.tsx';

// 4770: Üretim akışı sekmesinin "Üretim girişi" görünümü stok modülündedir (fason ve mal kabul yazımı oradadır); Üretim Emirleri stoğu
// ithal edemez (kat kuralı, ADR 0006). Ekran açılışta buraya kurulur (main.tsx); kurulmamışsa (testte, başka giriş noktasında) sekme yoktur.
export interface UretimGirisiOzellikleri { ara: string }

let ekran: ComponentType<UretimGirisiOzellikleri> | null = null;
export function uretimGirisiEkraniniKur(e: ComponentType<UretimGirisiOzellikleri> | null): void {
  ekran = e;
}
export const uretimGirisiVarMi = (): boolean => ekran !== null;
export function UretimGirisiYuvasi(o: UretimGirisiOzellikleri): ReactNode {
  const E = ekran;
  return E === null ? null : <Suspense fallback={<DurumKutusu durum="yukleniyor" />}><E {...o} /></Suspense>;
}
