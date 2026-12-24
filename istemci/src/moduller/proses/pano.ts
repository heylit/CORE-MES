import type { ProsesPanoSatiri } from '#paylasilan/sozlesme/proses.ts';

// Pano süzgeçleri (3923-1): proses zincirindeki boşluğa göre. "Açık emirde eksik": üretimdeki parçanın rotası, NC'si ya da PFMEA'sı yok.
export const PANO_SUZGECLERI = [
  { deger: 'hepsi', baslik: 'Hepsi' },
  { deger: 'emirde-eksik', baslik: 'Açık emirde eksik' },
  { deger: 'yuksek-acik', baslik: 'Yüksek AP açık' },
  { deger: 'aksiyon-geciken', baslik: 'Geciken aksiyon' },
  { deger: 'nc-onaysiz', baslik: 'NC onaysız ya da yok' },
  { deger: 'pfmea-yok', baslik: 'PFMEA yok' },
] as const;
export type PanoSuzgeci = (typeof PANO_SUZGECLERI)[number]['deger'];

const UYAR: Record<PanoSuzgeci, (s: ProsesPanoSatiri) => boolean> = {
  hepsi: () => true,
  'emirde-eksik': (s) => s.acikEmir > 0 && (s.rotaRevizyonu === null || s.nc === null || s.nc.onaysiz > 0 || s.pfmea === null),
  'yuksek-acik': (s) => (s.pfmea?.yuksekAcik ?? 0) > 0,
  'aksiyon-geciken': (s) => (s.pfmea?.gecikenAksiyon ?? 0) > 0,
  'nc-onaysiz': (s) => s.nc === null || s.nc.onaysiz > 0,
  'pfmea-yok': (s) => s.pfmea === null,
};

export const panoSay = (satirlar: readonly ProsesPanoSatiri[], suzgec: PanoSuzgeci): number => satirlar.filter(UYAR[suzgec]).length;

export function panoSuz(satirlar: readonly ProsesPanoSatiri[], suzgec: PanoSuzgeci, arama: string): ProsesPanoSatiri[] {
  const a = arama.trim().toLocaleLowerCase('tr');
  return satirlar.filter((s) => UYAR[suzgec](s)
    && (a === '' || s.malzeme.kod.toLocaleLowerCase('tr').includes(a) || (s.malzeme.ad ?? '').toLocaleLowerCase('tr').includes(a)));
}

// PFMEA girişindeki liste (4075): PFMEA durumuna göre.
export const PFMEA_SUZGECLERI = [
  { deger: 'hepsi', baslik: 'Hepsi' },
  { deger: 'var', baslik: 'PFMEA var' },
  { deger: 'yuksek-acik', baslik: 'Yüksek AP açık' },
  { deger: 'aksiyon', baslik: 'Aksiyon açık' },
  { deger: 'aksiyon-geciken', baslik: 'Geciken aksiyon' },
  { deger: 'yok', baslik: 'Başlatılmadı' },
] as const;
export type PfmeaListeSuzgeci = (typeof PFMEA_SUZGECLERI)[number]['deger'];

const PFMEA_UYAR: Record<PfmeaListeSuzgeci, (s: ProsesPanoSatiri) => boolean> = {
  hepsi: () => true,
  var: (s) => s.pfmea !== null,
  'yuksek-acik': (s) => (s.pfmea?.yuksekAcik ?? 0) > 0,
  aksiyon: (s) => (s.pfmea?.acikAksiyon ?? 0) > 0,
  'aksiyon-geciken': (s) => (s.pfmea?.gecikenAksiyon ?? 0) > 0,
  yok: (s) => s.pfmea === null,
};

export const pfmeaListeSay = (satirlar: readonly ProsesPanoSatiri[], suzgec: PfmeaListeSuzgeci): number => satirlar.filter(PFMEA_UYAR[suzgec]).length;

// PFMEA'sı olan parça önce, içinde açık yüksek öncelik çok olan, sonra geciken aksiyonu çok olan önce; sonra parça koduna göre.
export function pfmeaListeSuz(satirlar: readonly ProsesPanoSatiri[], suzgec: PfmeaListeSuzgeci, arama: string): ProsesPanoSatiri[] {
  return panoSuz(satirlar, 'hepsi', arama).filter(PFMEA_UYAR[suzgec]).sort((a, b) =>
    Number(b.pfmea !== null) - Number(a.pfmea !== null)
    || (b.pfmea?.yuksekAcik ?? 0) - (a.pfmea?.yuksekAcik ?? 0)
    || (b.pfmea?.gecikenAksiyon ?? 0) - (a.pfmea?.gecikenAksiyon ?? 0)
    || a.malzeme.kod.localeCompare(b.malzeme.kod, 'tr'));
}
