import { Rozet } from '../../ortak/arayuz/index.ts';
import { urunSatiri, useAraStok, type AraStok } from './statu.ts';

// 4660 (kart 2, b): ara stokun rozeti ve sönük "<ürün> için" satırı; başlık (ham malzeme) satırın kendi başlığındadır. Rozet dar ekranda kısalmaz, sarar: işlem adı ve "bitti" operatörün asıl bilgisi.
export function AraStokRozeti({ a, alt = urunSatiri(a) }: { a: AraStok; alt?: string | null }) {
  return (
    <span className="tc-ara-stok">
      <Rozet ton="bilgi">{a.rozet}</Rozet>
      {alt !== null && <span className="tc-ara-stok-alt">{alt}</span>}
    </span>
  );
}

// Satırın statü yeri: ara stokta rozet ve hangi ürün için, serbestte "Serbest".
export function StatuGosterimi({ statuId }: { statuId: number | null }) {
  const a = useAraStok()(statuId);
  return a === null ? <>{statuId === null ? 'Serbest' : `Statü #${statuId}`}</> : <AraStokRozeti a={a} />;
}
