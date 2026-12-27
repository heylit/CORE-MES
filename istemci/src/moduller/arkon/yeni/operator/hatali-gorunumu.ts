import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';

// "Hatalı parça" sayfasının grupları. Neden hep aynı yerdedir: operatör yerini ezberler.
export type HataliGrubu = 'offset' | 'takim' | 'program' | 'aparat' | 'malzeme' | 'parca' | 'diger';
const HATALI_GRUPLARI: readonly { id: HataliGrubu; ad: string; simge: SimgeAdi }[] = [
  { id: 'takim', ad: 'Takım', simge: 'takim' },
  { id: 'offset', ad: 'Offset ve sıfır', simge: 'sifir-noktasi' },
  { id: 'program', ad: 'Program', simge: 'kod' },
  { id: 'malzeme', ad: 'Malzeme', simge: 'cube' },
  { id: 'aparat', ad: 'Aparat', simge: 'mengene' },
  { id: 'parca', ad: 'Parça', simge: 'kumpas' },
  { id: 'diger', ad: 'Fason ve diğer', simge: 'list' },
];

// Köşe işareti hatanın kimin elinde olduğunu söyler: kişi operatör, dizüstü CAM, kumpas kalite, çanta takımhane, kamyon alt tedarik, bina iç üretim.
export interface HataliGorunumu { grup: HataliGrubu; simge: SimgeAdi; isaret: SimgeAdi | null }
const g = (grup: HataliGrubu, simge: SimgeAdi, isaret: SimgeAdi | null = null): HataliGorunumu => ({ grup, simge, isaret });
const KOD_GORUNUMU: Readonly<Record<string, HataliGorunumu>> = {
  'H-12': g('takim', 'takim-boyu', 'laptop'), 'H-13': g('takim', 'takim-boyu', 'alet-cantasi'), 'H-14': g('takim', 'takim-boyu', 'user'),
  'H-17': g('takim', 'takim', 'alet-cantasi'), 'H-18': g('takim', 'takim', 'user'), 'H-05': g('takim', 'kirik-takim'),
  'H-08': g('offset', 'offset', 'user'), 'H-09': g('offset', 'offset', 'kumpas'), 'H-10': g('offset', 'sifir-noktasi', 'user'), 'H-11': g('offset', 'sifir-noktasi', 'laptop'),
  'H-19': g('program', 'kod', 'laptop'), 'H-20': g('program', 'kod', 'user'),
  'H-15': g('aparat', 'mengene', 'x'), 'H-23': g('aparat', 'sok-tak', 'x'),
  'H-03': g('malzeme', 'catlak'), 'H-21': g('malzeme', 'cube', 'truck'), 'H-22': g('malzeme', 'cube', 'building'), 'H-16': g('malzeme', 'cekic'),
  'H-01': g('parca', 'kumpas', 'x'), 'H-02': g('parca', 'layers', 'x'), 'H-04': g('parca', 'birinci'), 'H-06': g('parca', 'talas'), 'H-07': g('diger', 'help'),
  'FSN-HURDA': g('diger', 'truck', 'x'), 'FSN-GELMEDI': g('diger', 'truck', 'clock'),
};

// Sonradan eklenen neden "Fason ve diğer" grubunda çıkar, hiçbiri kaybolmaz.
export const hataliGorunumu = (kod: string): HataliGorunumu => KOD_GORUNUMU[kod] ?? g('diger', 'alert');

export function hataliGruplari<T extends { code: string }>(nedenler: readonly T[]): { id: HataliGrubu; ad: string; simge: SimgeAdi; nedenler: T[] }[] {
  return HATALI_GRUPLARI.map((x) => ({ ...x, nedenler: nedenler.filter((n) => hataliGorunumu(n.code).grup === x.id) })).filter((x) => x.nedenler.length > 0);
}
