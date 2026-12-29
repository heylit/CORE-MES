import { Suspense, type ComponentType } from 'react';

// Kararı verilmiş hatalı parçayı rework istasyonuna yollayan düğme stoktan gelir; Kalite Merkezi stoku ithal edemez (kat kuralı).
export interface ReworkParcasi { id: number; ad: string; emirNo: string; adet: number; sonraki: { yer: string | null; hedef: string | null } | null }
type Dugme = ComponentType<{ parca: ReworkParcasi; gonderildi: () => void }>;
let kurulu: Dugme | null = null;
export function reworkGonderDugmesiniKur(dugme: Dugme): void { kurulu = dugme; }

export function ReworkGonderYuvasi(o: { parca: ReworkParcasi; gonderildi: () => void }) {
  const Kurulu = kurulu;
  return Kurulu === null ? null : <Suspense fallback={null}><Kurulu {...o} /></Suspense>;
}
