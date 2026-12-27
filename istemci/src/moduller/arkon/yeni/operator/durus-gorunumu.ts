import type { SimgeAdi } from '../../../../ortak/tasarim/simgeler.ts';
import { simgeSec } from './kurallar.ts';

// "Neden durdu?" sayfasının grupları. Neden hep aynı yerdedir: operatör yerini ezberler, liste sıklığa göre yer değiştirmez.
export type DurusGrubu = 'malzeme' | 'makine' | 'takim' | 'aparat' | 'program' | 'kalite' | 'temizlik' | 'kisi' | 'is';
export const DURUS_GRUPLARI: readonly { id: DurusGrubu; ad: string; simge: SimgeAdi }[] = [
  { id: 'malzeme', ad: 'Malzeme', simge: 'box' },
  { id: 'makine', ad: 'Makine ve enerji', simge: 'makine' },
  { id: 'takim', ad: 'Takım', simge: 'takim' },
  { id: 'aparat', ad: 'Aparat ve alet', simge: 'mengene' },
  { id: 'program', ad: 'Program ve çizim', simge: 'laptop' },
  { id: 'kalite', ad: 'Kalite ve ölçüm', simge: 'kumpas' },
  { id: 'temizlik', ad: 'Temizlik ve talaş', simge: 'supurge' },
  { id: 'kisi', ad: 'Kişi ve mola', simge: 'user' },
  { id: 'is', ad: 'İş emri ve diğer', simge: 'list' },
];

// isaret: ana simgenin köşesindeki küçük işaret (saat: bekleniyor, x: yok, uyarı: arızalı).
export interface DurusGorunumu { grup: DurusGrubu; simge: SimgeAdi; isaret: SimgeAdi | null }
const g = (grup: DurusGrubu, simge: SimgeAdi, isaret: SimgeAdi | null = null): DurusGorunumu => ({ grup, simge, isaret });
const KOD_GORUNUMU: Readonly<Record<string, DurusGorunumu>> = {
  'D-01': g('malzeme', 'depo-rafi', 'clock'), 'D-28': g('malzeme', 'truck', 'clock'), 'D-29': g('malzeme', 'ege', 'clock'), 'D-30': g('malzeme', 'route', 'clock'),
  'D-31': g('malzeme', 'sok-tak'), 'D-37': g('malzeme', 'box', 'alert'),
  'D-02': g('makine', 'makine', 'alert'), 'D-08': g('makine', 'gear'), 'D-03': g('makine', 'fis', 'x'), 'D-27': g('makine', 'bolt', 'alert'), 'D-21': g('makine', 'hava', 'x'),
  'D-04': g('takim', 'kesici-uc', 'rotate'), 'D-38': g('takim', 'takim', 'clock'), 'D-39': g('takim', 'search'),
  'D-13': g('aparat', 'mengene', 'clock'), 'D-14': g('aparat', 'tool'), 'D-22': g('aparat', 'alet-cantasi', 'clock'), 'D-43': g('aparat', 'civata'),
  'D-06': g('program', 'kod', 'edit'), 'D-16': g('program', 'laptop', 'clock'), 'D-19': g('program', 'file', 'x'), 'D-34': g('program', 'mail', 'clock'), 'D-20': g('program', 'moon', 'x'),
  'D-05': g('kalite', 'makine', 'clock'), 'D-25': g('kalite', 'clipboard-check', 'clock'), 'D-26': g('kalite', 'moon', 'clock'), 'D-12': g('kalite', 'birinci'),
  'D-33': g('kalite', 'kumpas'), 'D-32': g('kalite', 'mastar', 'clock'), 'D-35': g('kalite', 'wrench'),
  'D-36': g('temizlik', 'firca'), 'D-40': g('temizlik', 'cart'), 'D-41': g('temizlik', 'supurge'), 'D-42': g('temizlik', 'talas'),
  'D-09': g('kisi', 'meal'), 'D-18': g('kisi', 'coffee'), 'D-17': g('kisi', 'cami'), 'D-10': g('kisi', 'users'), 'D-07': g('kisi', 'user', 'x'), 'D-24': g('kisi', 'helmet', 'x'),
  'D-23': g('is', 'list', 'clock'), 'D-11': g('is', 'list', 'x'), 'IS-DEGISIMI': g('is', 'rotate'), 'CIHAZ-DEVRI': g('is', 'login'), 'D-15': g('is', 'help'),
};

// Yöneticinin seçtiği simge önce gelir; sonradan eklenen neden "İş emri ve diğer" grubunda çıkar, hiçbiri kaybolmaz.
export function durusGorunumu(kod: string, simge: string | null | undefined): DurusGorunumu {
  const bilinen = KOD_GORUNUMU[kod] ?? g('is', 'stop');
  return simge ? { grup: bilinen.grup, simge: simgeSec(simge, bilinen.simge), isaret: null } : bilinen;
}

export function durusGruplari<T extends { code: string; i?: string | null | undefined; active?: boolean | undefined }>(nedenler: readonly T[]): { id: DurusGrubu; ad: string; simge: SimgeAdi; nedenler: T[] }[] {
  return DURUS_GRUPLARI.map((x) => ({ ...x, nedenler: nedenler.filter((n) => n.active !== false && durusGorunumu(n.code, n.i).grup === x.id) })).filter((x) => x.nedenler.length > 0);
}
