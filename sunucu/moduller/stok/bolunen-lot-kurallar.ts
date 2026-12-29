import { rezervePaylari } from './kurallar.ts';

const sifirdan = (x: bigint): bigint => (x > 0n ? x : 0n);

// Partilerin, işin lotunda boşta duran parçadan alacağı pay. kalan: partinin ihtiyacından lotuna bugüne dek geçen düşülmüş; işlediği ve hurdaya
// ayırdığı düşülmez, yoksa parti işledikçe yeni pay alırdı. hepsi: iş bütünüyle dağıtılmıştır, artan ana işte kalmaz; paylarını almış partilere
// adetleriyle bölünür.
export function partiPaylari(bosta: bigint, partiler: readonly { kalan: bigint; adet: number }[], g: { hepsi: boolean; tam: boolean }): bigint[] {
  const kalanlar = partiler.map((p) => sifirdan(p.kalan));
  const istenen = kalanlar.reduce((t, x) => t + x, 0n);
  if (bosta <= 0n) return partiler.map(() => 0n);
  if (!g.hepsi && istenen <= bosta) return kalanlar;
  return rezervePaylari(bosta, istenen > 0n ? kalanlar.map(Number) : partiler.map((p) => p.adet), g.tam);
}

// Lot satırlarının bölünebilen kadarı: yoldaki, hazırlık yerindeki ve aynı yer ile hâldeki eksinin karşılığı işin lotunda bekler.
export interface LotSatiri { lotId: number; malzemeId: number; partiId: number; konumId: number; statuId: number | null; kalite: string; miktar: bigint; yolda: bigint; hazirlikta: boolean }
export function bolunebilenler<T extends LotSatiri>(satirlar: readonly T[]): (T & { bosta: bigint })[] {
  const yeri = (x: LotSatiri): string => [x.malzemeId, x.konumId, x.statuId].join('|');
  const eksi = new Map<string, bigint>();
  for (const x of satirlar) if (x.miktar < 0n) eksi.set(yeri(x), (eksi.get(yeri(x)) ?? 0n) - x.miktar);
  return satirlar.flatMap((x) => {
    if (x.miktar <= 0n || x.hazirlikta || (x.kalite !== 'serbest' && x.kalite !== 'sartli')) return [];
    const bos = sifirdan(x.miktar - x.yolda), acik = eksi.get(yeri(x)) ?? 0n, kapanan = acik < bos ? acik : bos;
    eksi.set(yeri(x), acik - kapanan);
    return bos > kapanan ? [{ ...x, bosta: bos - kapanan }] : [];
  });
}
