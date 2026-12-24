import type { PfmeaIsOgesi } from '#paylasilan/sozlesme/proses.ts';

// 4181 b: kontrol planının makine sütunu PFMEA yapı analizindeki "makine" iş öğeleridir (operasyon başına, PFMEA sırasıyla, tekrarsız).
// Operasyon kimlikle eşlenir: rotadan kalkmış ya da operasyonu belirsiz öğenin eski numarası başka operasyona makine yazmasın.
// Makine öğesi olmayan operasyon haritada yer almaz (ekranda boş görünür; ad uydurulmaz).
export function makineHaritasi(ogeler: readonly PfmeaIsOgesi[], operasyonlar: readonly { operasyonId: number; opNo: number }[]): Map<number, string> {
  const numara = new Map(operasyonlar.map((o) => [o.operasyonId, o.opNo]));
  const op = new Map<number, string[]>();
  for (const o of [...ogeler].sort((a, b) => a.sira - b.sira)) {
    const opNo = o.operasyonId === null ? undefined : numara.get(o.operasyonId);
    if (o.tur !== 'makine' || opNo === undefined) continue;
    const ad = o.ad.trim();
    const liste = op.get(opNo) ?? [];
    if (ad !== '' && !liste.includes(ad)) op.set(opNo, [...liste, ad]);
  }
  return new Map([...op].map(([no, adlar]) => [no, adlar.join(', ')]));
}

// 4207 madde 2: karakteristik sınıf tonu PFMEA ve Kalite Merkezi'nde tektir (Kalite Merkezi buradan alır; katman yönü proses -> kalite değil).
// SC önemli, IC iç önemli; CC, KK ve sınıfsız kritik ("Kritik") hata tonundadır.
export const sinifTonu = (s: string): 'hata' | 'uyari' | 'bilgi' => (s === 'SC' ? 'uyari' : s === 'IC' ? 'bilgi' : 'hata');
