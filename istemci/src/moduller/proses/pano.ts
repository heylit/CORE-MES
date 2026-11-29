import type { ProsesPanoSatiri } from '#paylasilan/sozlesme/proses.ts';

// Pano süzgeçleri (3923-1): proses zincirindeki boşluğa göre. "Açık emirde eksik": üretimdeki parçanın rotası, NC'si ya da PFMEA'sı yok.
export const PANO_SUZGECLERI = [
  { deger: 'hepsi', baslik: 'Hepsi' },
  { deger: 'emirde-eksik', baslik: 'Açık emirde eksik' },
  { deger: 'yuksek-acik', baslik: 'Yüksek AP açık' },
  { deger: 'nc-onaysiz', baslik: 'NC onaysız ya da yok' },
  { deger: 'pfmea-yok', baslik: 'PFMEA yok' },
] as const;
export type PanoSuzgeci = (typeof PANO_SUZGECLERI)[number]['deger'];

const UYAR: Record<PanoSuzgeci, (s: ProsesPanoSatiri) => boolean> = {
  hepsi: () => true,
  'emirde-eksik': (s) => s.acikEmir > 0 && (s.rotaRevizyonu === null || s.nc === null || s.nc.onaysiz > 0 || s.pfmea === null),
  'yuksek-acik': (s) => (s.pfmea?.yuksekAcik ?? 0) > 0,
  'nc-onaysiz': (s) => s.nc === null || s.nc.onaysiz > 0,
  'pfmea-yok': (s) => s.pfmea === null,
};

export const panoSay = (satirlar: readonly ProsesPanoSatiri[], suzgec: PanoSuzgeci): number => satirlar.filter(UYAR[suzgec]).length;

export function panoSuz(satirlar: readonly ProsesPanoSatiri[], suzgec: PanoSuzgeci, arama: string): ProsesPanoSatiri[] {
  const a = arama.trim().toLocaleLowerCase('tr');
  return satirlar.filter((s) => UYAR[suzgec](s)
    && (a === '' || s.malzeme.kod.toLocaleLowerCase('tr').includes(a) || (s.malzeme.ad ?? '').toLocaleLowerCase('tr').includes(a)));
}
