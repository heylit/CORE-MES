import { Suspense, type ComponentType, type ReactNode } from 'react';
import { DurumKutusu } from './DurumKutusu.tsx';

// 4877: Onaylar sayfasından açılan kurul imzası Kalite Merkezi'nindir; bildirim modülü onu ithal edemez (kat kuralı, ADR 0006). Ekran açılışta
// buraya kurulur (parcalar.ts); kurulmamışsa pencere açılmaz.
export interface KurulImzasiOzellikleri { id: number; kapat: () => void }

let ekran: ComponentType<KurulImzasiOzellikleri> | null = null;
export function kurulImzasiEkraniniKur(e: ComponentType<KurulImzasiOzellikleri> | null): void {
  ekran = e;
}
export function KurulImzasiYuvasi(o: KurulImzasiOzellikleri): ReactNode {
  const E = ekran;
  return E === null ? null : <Suspense fallback={<DurumKutusu durum="yukleniyor" />}><E {...o} /></Suspense>;
}
