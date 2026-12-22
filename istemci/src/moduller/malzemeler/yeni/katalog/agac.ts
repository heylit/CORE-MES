import * as K from '../kurallar/index.ts';
import type { KuralBaglami } from '../kurallar/index.ts';
import type { KartKaydi } from '../tipler.ts';
import { turAdi } from './kategori.ts';
import { fasetDegerleri, type FiltreSecimi } from './liste.ts';
import { sekmeSec, TUMU, TUR_SIRASI } from './tur-sekmeleri.ts';

// 4715: tür > aile > sınıf ağacı. Ağacın kendi süzgeci yoktur: dal, süzgeç panelinin tür, aile, sınıf ve parça tipi
// seçimlerini yazar; sayısı da aynı fasetin sayısıdır.
export interface Dal { yol: string; ad: string; sayi: number; sec: FiltreSecimi; alt: Dal[] }
const AGAC_ALANLARI = ['tur', 'aile', 'sinif', 'tip'];

export function agacKur(kayitlar: readonly KartKaydi[], sec: FiltreSecimi, b: KuralBaglami): Dal[] {
  const ad = (k: string, v: string) => K.filtreEtiketleri({ [k]: [v] }, b)[0]?.et ?? v;
  const turler = new Map(K.fasetSayilari(kayitlar, sekmeSec(sec, TUMU), b).tur ?? []);
  const sirali = [...TUR_SIRASI, ...[...turler.keys()].filter((t) => !(TUR_SIRASI as readonly string[]).includes(t))];
  return sirali.flatMap((tur): Dal[] => {
    const taban = sekmeSec(sec, tur);
    const say = K.fasetSayilari(kayitlar, taban, b);
    const sayi = K.filtreUygula(kayitlar, taban, undefined, b).length;
    if (sayi === 0) return [];
    const dallar = (k: string, alt: (v: string) => Dal[] = () => []): Dal[] => (say[k] ?? []).map(([v, n]) => ({
      // Kategori adı süzgeçte türle gelir ("Sarf · Kesici takım"); ağaçta tür zaten üst daldır.
      yol: `${tur}/${v}`, ad: k === 'aile' ? ad(k, v).replace(/^[^·]+ · /, '') : ad(k, v), sayi: n, sec: { ...taban, [k]: [v] }, alt: alt(v),
    }));
    const siniflar = (aile: string): Dal[] => (say['sinif'] ?? []).filter(([v]) => `HM|${v.split('|')[0]!}` === aile)
      .map(([v, n]) => ({ yol: `${tur}/${aile}/${v}`, ad: ad('sinif', v), sayi: n, sec: { ...taban, aile: [aile], sinif: [v] }, alt: [] }));
    return [{ yol: tur, ad: turAdi(tur, b), sayi, sec: taban, alt: tur === 'yarimamul' ? dallar('tip') : dallar('aile', siniflar) }];
  });
}

const ayni = (a: FiltreSecimi, c: FiltreSecimi) => AGAC_ALANLARI.every((k) => fasetDegerleri(a, k).join('\u001f') === fasetDegerleri(c, k).join('\u001f'));

// Kökten seçili dala yol; hiçbir dala uymayan süzgeçte (birden çok aile gibi) boş.
export function seciliYol(dallar: readonly Dal[], sec: FiltreSecimi): string[] {
  for (const d of dallar) {
    if (ayni(d.sec, sec)) return [d.yol];
    const alt = seciliYol(d.alt, sec);
    if (alt.length > 0) return [d.yol, ...alt];
  }
  return [];
}

export const agacBos = (sec: FiltreSecimi): boolean => AGAC_ALANLARI.every((k) => fasetDegerleri(sec, k).length === 0);
