import { EtiketSimgesi } from '../karar-etiketi.tsx';

// 3713, 4871: kapanan GKK'nın lot etiketi.
export function LotEtiketiDugmesi({ partiId, lotNo, ikon = false }: { partiId: number; lotNo: string | null; ikon?: boolean }) {
  return <EtiketSimgesi tur="lot" id={partiId} ad={lotNo ?? 'Lot'} ikon={ikon} />;
}
