import type { Db } from '#cekirdek/db.ts';
import * as sorgular from '../sorgular.ts';
import { acikNcrPartileri } from './dis-akis.ts';

// 5385: açık bir uygunsuzluğun ayırdığı ya da kırmızı saydığı parçanın durduğu lotlar. Lot numarası kayda uymasa da parça o kaydın kararını bekler:
// başka kapanış ve kalkan lot reddi onu serbest bırakmaz. Sevk engeli bu kadar geniş değildir, yoksa bütün hammadde lotu sevke kapanırdı.
export type AcikKaydinKirmizisiCozucusu = (db: Db, partiIdler: readonly number[], bosalan: readonly number[]) => Promise<ReadonlySet<number>>;
let kirmiziCozucu: AcikKaydinKirmizisiCozucusu | null = null;
export function acikKaydinKirmizisiCozucusuKaydet(c: AcikKaydinKirmizisiCozucusu | null): void { kirmiziCozucu = c; }

// bosalan (5572): kırmızısı ürüne sarf edilmiş girdi lotları; açık kayıt parçayı orada saydıysa ürünü de tutar.
export async function acikUygunsuzlukTutar(db: Db, bakiyeler: readonly { partiId: number | null }[], bosalan: readonly number[] = []): Promise<ReadonlySet<number>> {
  const partiler = [...new Set(bakiyeler.flatMap((b) => b.partiId ?? []))];
  const uyan = await acikNcrPartileri(db, bakiyeler);
  return kirmiziCozucu === null || partiler.length === 0 ? uyan : new Set([...uyan, ...await kirmiziCozucu(db, partiler, bosalan)]);
}

// 5565: bırakmayan bir kararla (Hurda gibi) kapanmış uygunsuzluğun, lot reddiyle zaten kırmızıyken saydığı parça. Yeniden sunulan lotun kabulü onu bırakmaz.
// sahip: parça sayılırken onu tutan öteki uygunsuzluk; lot reddiyle kırmızıysa null.
export interface KapaliKaydinSaydigi { partiId: number; konumId: number; statuId: number | null; miktar: bigint; sayildi: number; sahip: string | null }
export type KapaliKaydinSaydigiCozucusu = (db: Db, partiIdler: readonly number[]) => Promise<readonly KapaliKaydinSaydigi[]>;
let sayilanCozucu: KapaliKaydinSaydigiCozucusu | null = null;
export function kapaliKaydinSaydigiCozucusuKaydet(c: KapaliKaydinSaydigiCozucusu | null): void { sayilanCozucu = c; }
export const kapaliKaydinSaydigi: KapaliKaydinSaydigiCozucusu = async (db, partiIdler) => (sayilanCozucu === null || partiIdler.length === 0 ? [] : sayilanCozucu(db, partiIdler));

export const sonStokHareketi = (db: Db): Promise<number> => sorgular.sonHareketKimligi(db);
