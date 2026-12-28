// 5385: "Hangi parçalar etkilendi?" sorusuna deneme cevabı.
import type { KmEtkilenenSorusu } from '#paylasilan/sozlesme/kalite-merkezi.ts';

export type EtkilenenSoru = KmEtkilenenSorusu['etkilenenParcalar'];
export type EtkilenenSecim = { anahtar: string; miktar: string }[];
const islenmemisMi = (s: EtkilenenSoru['satirlar'][number]): boolean => !s.parca.endsWith(' bitmiş');
// İşlenmemişten başlayarak kırmızı olmayan parça.
export function ilkSatirlar(s: EtkilenenSoru): EtkilenenSecim {
  let kalan = Number(s.miktar);
  const secim: EtkilenenSecim = [];
  for (const x of s.satirlar.filter((y) => ['serbest', 'sartli', 'karar_bekliyor'].includes(y.hal)).sort((a, b) => Number(islenmemisMi(b)) - Number(islenmemisMi(a)))) {
    const miktar = Math.min(kalan, Number(x.enCok));
    if (miktar > 0) secim.push({ anahtar: x.anahtar, miktar: String(miktar) });
    kalan -= miktar;
  }
  return secim.length > 0 ? secim : [{ anahtar: s.satirlar[0]!.anahtar, miktar: '0' }];
}
