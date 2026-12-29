import { donenMetni, girdigiHal, type GeriDonen } from '../stok/disari.ts';

// 5488: elle geri alınan çıkışla lota dönen malzeme uygunsuzluğa nasıl katılır, kişiye ne söylenir (saf hesap).

const enAz = (a: bigint, b: bigint): bigint => (a < b ? a : b);

// Uygunsuzluğun aldığı ve geride kalan. istenen: kaydın daha ayıracağı; miktarı boş kayıtta null (lotun hepsi).
export function katilanlar(donenler: readonly GeriDonen[], istenen: bigint | null): { katilan: GeriDonen[]; kalan: GeriDonen[] } {
  let aranan = istenen;
  const katilan: GeriDonen[] = [], kalan: GeriDonen[] = [];
  for (const d of donenler) {
    const miktar = aranan === null ? d.miktar : enAz(d.miktar, aranan > 0n ? aranan : 0n);
    if (aranan !== null) aranan -= miktar;
    if (miktar > 0n) katilan.push({ ...d, miktar });
    if (miktar < d.miktar) kalan.push({ ...d, miktar: d.miktar - miktar });
  }
  return { katilan, kalan };
}

export interface LotunGeriDoneni {
  lotNo: string;
  katilan: readonly { no: string; donenler: readonly GeriDonen[] }[];
  kalan: readonly GeriDonen[];
  // Kalan için uyan ama miktarı dolmuş açık kayıtlar; çıkıştan sonra parçayı bırakmayan kararla kapanmış son kayıt.
  dolu: readonly string[]; kapanan: { no: string; karar: string } | null;
}
export function geriDonenMetni(l: LotunGeriDoneni): string | null {
  const cumleler = l.katilan.map((k) => `geri gelen ${donenMetni(k.donenler)} ${k.no} uygunsuzluğuna katıldı, kırmızı girdi.`);
  if (l.kalan.length > 0) {
    const giren = `${l.katilan.length > 0 ? 'kalan' : 'geri gelen'} ${donenMetni(l.kalan)} ${girdigiHal(l.kalan)} girdi`;
    if (l.dolu.length > 0) cumleler.push(`${giren}; açık uygunsuzluğun (${l.dolu.join(', ')}) miktarı doldu. O da uygunsuzsa kayıttaki miktarı artırın.`);
    else if (l.kapanan !== null) cumleler.push(`${giren}; lot ${l.kapanan.no} uygunsuzluğunda "${l.kapanan.karar}" kararı aldı. O da uygunsuzsa yeni uygunsuzluk açın.`);
  }
  if (cumleler.length === 0) return null;
  return `Lot ${l.lotNo}: ${cumleler.map((c, i) => (i === 0 ? c : c.charAt(0).toLocaleUpperCase('tr') + c.slice(1))).join(' ')}`;
}
