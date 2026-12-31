import type { Db } from '#cekirdek/db.ts';
import * as sorgular from '../sorgular.ts';
import type { SoyPartisi } from '../sorgular.ts';
import { hurdaLotuMu, karantinaLotuMu } from '../uretim-lotu-kurallar.ts';

// 5504: lottan doğmuş ve lotun geldiği üretim lotları (işe verme, bölme, birleşme, devir, yeniden işleme). Salt okur.
const hataliLotu = (lotNo: string | null): boolean => karantinaLotuMu(lotNo) || hurdaLotuMu(lotNo);

// Hatalı parçanın lotundan doğana uzanılmaz: o parçanın kararı hatalı parça kaydındadır.
export async function lottanDoganlar(db: Db, partiIdler: readonly number[]): Promise<SoyPartisi[]> {
  if (partiIdler.length === 0) return [];
  const doganlar = await sorgular.lottanDoganPartiler(db, partiIdler);
  if (doganlar.length === 0) return [];
  const hatalilar = new Set((await sorgular.partilerinUretimLotlari(db, partiIdler)).filter((l) => hataliLotu(l.lotNo)).map((l) => l.partiId));
  return doganlar.filter((d) => !hatalilar.has(d.sorulan));
}
export const lotlarinGeldigi = async (db: Db, partiIdler: readonly number[]): Promise<SoyPartisi[]> =>
  (partiIdler.length === 0 ? [] : sorgular.lotunGeldigiPartiler(db, partiIdler));

// Lotlar ve geldikleri lotlar: lot başına doğrudan üstleri, hepsinin kimliği ve emirleri.
export async function lotlarinSoyu(db: Db, lotIdler: readonly number[]): Promise<{ ustler: Map<number, number[]>; idler: number[]; emirler: number[] }> {
  const ustler = new Map<number, number[]>();
  const hepsi = new Set(lotIdler);
  for (let yeni = [...hepsi]; yeni.length > 0;) {
    const satirlar = await sorgular.lotUstleri(db, yeni);
    yeni = [];
    for (const { alt, ust } of satirlar) {
      ustler.set(alt, [...(ustler.get(alt) ?? []), ust]);
      if (!hepsi.has(ust)) { hepsi.add(ust); yeni.push(ust); }
    }
  }
  const idler = [...hepsi];
  return { ustler, idler, emirler: [...new Set((await sorgular.lotEmirleri(db, idler)).map((l) => l.uretimEmriId))] };
}
