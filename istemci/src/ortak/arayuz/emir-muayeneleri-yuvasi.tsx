import { Suspense, type ComponentType, type ReactNode } from 'react';

// 5526: emrin kaynağında muayene kararları ve belgeleri Üretim Emirleri'nden gelir; Sevkiyat onu ithal edemez (kat kuralı, ADR 0006).
export interface EmirMuayeneleriOzellikleri { emirId: number; cerceve: (icerik: ReactNode) => ReactNode }
type Bolum = ComponentType<EmirMuayeneleriOzellikleri>;
let kurulu: Bolum | null = null;
export function emirMuayeneleriniKur(bolum: Bolum | null): void { kurulu = bolum; }

export function EmirMuayeneleriYuvasi(o: EmirMuayeneleriOzellikleri): ReactNode {
  const Kurulu = kurulu;
  return Kurulu === null ? null : <Suspense fallback={null}><Kurulu {...o} /></Suspense>;
}
