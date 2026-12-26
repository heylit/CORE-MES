import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import { hurdaTabaniIhlali, type HurdaTabani } from './kurallar.ts';
import * as s from './sorgular.ts';

// Hatalı markalanan parçanın hurdası seri numarasıyla kayıtlıdır; adımın hurdası o parçaların altına düzeltilirse emir ile seri kaydı ayrışır.
// Markalama bu modülü okur; çözücü kablolamayla bağlanır, salt okunurdur. Bağlı değilse taban yoktur.
export type HurdaTabaniCozucusu = (db: Db, uretimEmriId: number) => Promise<readonly HurdaTabani[]>;
let cozucu: HurdaTabaniCozucusu | null = null;
export function hurdaTabaniCozucusuKaydet(c: HurdaTabaniCozucusu | null): void { cozucu = c; }

async function adimHurdalari(db: Db, emirId: number): Promise<{ opNo: number; hurda: number }[]> {
  const adimlar = await s.isEmirleriGetir(db, [emirId]);
  const sayac = new Map((await s.adimSayaclariGetir(db, adimlar.map((a) => a.id))).map((x) => [x.isEmriId, x.hurda]));
  return adimlar.map((a) => ({ opNo: a.opNo, hurda: sayac.get(a.id) ?? 0 }));
}

// Yazıp denetler: neden değişimi hurdayı düşürüp aynı işlemde geri ekler, yalnız net sonuç sayılır. Emir kilidini çağıran almıştır.
export async function hurdaTabaniniKoru<T>(db: Db, emirId: number, yaz: () => Promise<T>): Promise<T> {
  const taban = cozucu === null ? [] : await cozucu(db, emirId);
  if (taban.length === 0) return yaz();
  const once = await adimHurdalari(db, emirId);
  const sonuc = await yaz();
  const ihlal = hurdaTabaniIhlali(taban, once, await adimHurdalari(db, emirId));
  if (ihlal !== null) throw cakisma(ihlal);
  return sonuc;
}
