import type { Basilmayan } from '#paylasilan/sozlesme/etiket-merkezi.ts';
import { Dugme } from '../../ortak/arayuz/index.ts';

// 5346: hatalı parçanın lotuna malzeme kartı basılmaz; istenen kâğıdın yerine basılacak hatalı parça etiketi tek dokunuşla açılır.
export function HataliEtiketiAc({ basilmayanlar, ac, birincil = false }: { basilmayanlar: readonly Basilmayan[]; ac: (kayitId: number) => void; birincil?: boolean }) {
  const hatalilar = basilmayanlar.filter((b) => b.hataliKaydiId !== undefined);
  if (hatalilar.length === 0) return null;
  return (
    <div className="tc-etk-dugmeler">
      {hatalilar.map((b) => <Dugme key={b.id} simge="tag" tur={birincil ? 'birincil' : 'ikincil'} onClick={() => ac(b.hataliKaydiId!)}>{hatalilar.length === 1 ? 'Hatalı parça etiketini aç' : `${b.baslik ?? 'Lot'} hatalı etiketini aç`}</Dugme>)}
    </div>
  );
}
