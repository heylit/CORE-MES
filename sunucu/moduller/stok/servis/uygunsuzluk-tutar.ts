import type { Db } from '#cekirdek/db.ts';
import * as sorgular from '../sorgular.ts';
import { acikNcrPartileri } from './dis-akis.ts';

// 5385: açık bir uygunsuzluğun ayırdığı ya da kırmızı saydığı parçanın durduğu lotlar. Lot numarası kayda uymasa da parça o kaydın kararını bekler:
// başka kapanış ve kalkan lot reddi onu serbest bırakmaz. Sevk engeli bu kadar geniş değildir, yoksa bütün hammadde lotu sevke kapanırdı.
export type AcikKaydinKirmizisiCozucusu = (db: Db, partiIdler: readonly number[]) => Promise<ReadonlySet<number>>;
let kirmiziCozucu: AcikKaydinKirmizisiCozucusu | null = null;
export function acikKaydinKirmizisiCozucusuKaydet(c: AcikKaydinKirmizisiCozucusu | null): void { kirmiziCozucu = c; }

export async function acikUygunsuzlukTutar(db: Db, bakiyeler: readonly { partiId: number | null }[]): Promise<ReadonlySet<number>> {
  const partiler = [...new Set(bakiyeler.flatMap((b) => b.partiId ?? []))];
  const uyan = await acikNcrPartileri(db, bakiyeler);
  return kirmiziCozucu === null || partiler.length === 0 ? uyan : new Set([...uyan, ...await kirmiziCozucu(db, partiler)]);
}

export const sonStokHareketi = (db: Db): Promise<number> => sorgular.sonHareketKimligi(db);
