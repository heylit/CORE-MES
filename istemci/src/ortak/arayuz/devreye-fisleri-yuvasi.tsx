import { Suspense, type ComponentType, type ReactNode } from 'react';
import type { DevreyeFisi } from '#paylasilan/sozlesme/stok.ts';
import { DurumKutusu } from './DurumKutusu.tsx';

// 4760 D4: emrin Fişler sekmesindeki devreye alma fişleri ve satır düzeltmesi stok modülündedir (yazan uçlar oradadır); Üretim Emirleri
// stoğu ithal edemez (kat kuralı, ADR 0006). Açılışta buraya kurulur (main.tsx); kurulmamışsa bölüm ve "Düzelt" düğmesi yoktur.
export interface DevreyeFisiParcalari {
  Fisler: ComponentType<{ fisler: readonly DevreyeFisi[] }>;
  DuzeltPenceresi: ComponentType<{ hareketId: number; kapat: () => void }>;
}

let parcalar: DevreyeFisiParcalari | null = null;
export function devreyeFisiParcalariniKur(p: DevreyeFisiParcalari | null): void {
  parcalar = p;
}
export const devreyeFisleriVarMi = (): boolean => parcalar !== null;
export function DevreyeFisleriYuvasi(o: { fisler: readonly DevreyeFisi[] }): ReactNode {
  return parcalar === null ? null : <Suspense fallback={<DurumKutusu durum="yukleniyor" />}><parcalar.Fisler {...o} /></Suspense>;
}
export function DevreyeDuzeltYuvasi(o: { hareketId: number; kapat: () => void }): ReactNode {
  return parcalar === null ? null : <Suspense fallback={null}><parcalar.DuzeltPenceresi {...o} /></Suspense>;
}
