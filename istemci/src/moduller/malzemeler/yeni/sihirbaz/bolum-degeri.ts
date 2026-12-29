import * as K from '../kurallar/index.ts';
import * as S from '../sabitler/index.ts';
import type { KuralBaglami } from '../kurallar/index.ts';
import type { SihirbazAdimi } from './AdimCubugu.tsx';
import type { Taslak } from './durum.ts';

const EN_COK_DEGER = 3;
const TEKNIK = 4;
const KATEGORILER: Partial<Record<string, Record<string, { ad: string } | undefined>>> = { sarf: S.SARF_KAT, demirbas: S.DB_KAT, hizmet: S.HZ_KAT };

function genelDeger(d: Taslak, b: KuralBaglami, i: number): string {
  const tur = d.tur ?? 'hammadde';
  if (i === 0) return [S.TURLER[tur]?.ad, KATEGORILER[tur]?.[String(d.g.kat ?? '')]?.ad].filter(Boolean).join(' · ');
  const adim = K.turAdimlari(d, b)[i - 1];
  if (adim?.ozel === 'ops') return d.ops?.length ? `${String(d.ops.length)} operasyon` : '';
  if (adim?.ozel === 'ticari') return [K.finalBirim(d, b), d.com.ted].filter(Boolean).join(' · ');
  return (adim?.alanlar ?? []).filter((a) => K.gAlanGorunur(d, a, b)).map((a) => K.gAlanDegeri(d, a, b)).filter(Boolean).slice(0, EN_COK_DEGER).join(' · ');
}

// Kapalı bölümün başlığında kartın o bölümden taşıdığı değer yazar. Açılmamış bölümün varsayılanı da kayda gider; o yüzden o da görünür.
export function bolumDegeri(d: Taslak, b: KuralBaglami, adim: SihirbazAdimi, son: number): string {
  if (adim.no === son) return K.finalAc(d, 0, b);
  if (K.isGen(d, b)) return genelDeger(d, b, adim.no);
  if (adim.no === TEKNIK) {
    const elle = Object.keys(d.ov).length;
    return elle ? `${String(elle)} değer elle girildi` : 'Kaliteden gelen değerler';
  }
  return adim.deger ?? '';
}

export const ticariAdimiNo = (d: Taslak, b: KuralBaglami, adimlar: readonly SihirbazAdimi[]): number =>
  (K.isGen(d, b) ? Math.max(1, adimlar.findIndex((a) => a.ozel === 'ticari' || a.ozel === 'alis')) : 5);

export interface Eksik { no: number; metin: string }

// Ayarda zorunlu işaretlenen boş alanlar, bölüm başına tek satır.
export function onayEksikSatirlari(d: Taslak, b: KuralBaglami): Eksik[] {
  const m = new Map<number, string[]>();
  for (const x of K.onayEksikleri(d, b)) m.set(x.no, [...(m.get(x.no) ?? []), x.ad]);
  return [...m].map(([no, adlar]) => ({ no, metin: `Boş: ${adlar.join(', ')}.` }));
}

// Kaydet'in durduğu yerler, bölüm sırasıyla (kaydet.ts ile aynı sınır: hammaddede ilk üç bölüm, varyantta ilk iki, öteki türlerde özete kadar).
export function kartEksikleri(d: Taslak, b: KuralBaglami, son: number, metin: (i: number) => string | null): Eksik[] {
  const sinir = K.isGen(d, b) ? son : 3;
  const l: Eksik[] = [];
  for (let i = 0; i < sinir; i += 1) {
    const m = metin(i);
    if (m !== null) l.push({ no: i, metin: m });
  }
  return l;
}
