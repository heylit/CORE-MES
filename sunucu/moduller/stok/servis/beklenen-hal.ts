import type { Db } from '#cekirdek/db.ts';
import { adimliEmirAyrintisi, uretimEmriOzeti } from '../../uretim-emirleri/disari.ts';
import { adimStatusu } from './uretim.ts';

// İşin bir adımı bu hâldeki parçayı üretir mi: başka işten gelen parça ancak o zaman işin rotasında ilerler. Hâl operasyonu ve rota
// revizyonunu birlikte taşır; emrin revizyonuna bakmak yetmez, rota güncellenince parçanın revizyonu emrinkinden ayrılır.
export async function rotasindaMi(db: Db, emir: number, malzemeNo: number, statuId: number): Promise<boolean> {
  if (adimStatusu === null) return false;
  const oplar = (await adimliEmirAyrintisi(db, emir)).isEmirleri.map((i) => i.opNo);
  for (const opNo of oplar) if ((await adimStatusu(db, { malzemeNo, opNo, uretimEmriId: emir })) === statuId) return true;
  // Kol ilk adımında, geldiği işin bir önceki operasyonundan çıkan parçayı bekler; o operasyon kolun kendi rotasında yoktur.
  for (let ust = (await uretimEmriOzeti(db, emir))?.ustEmirId ?? null; ust !== null; ust = (await uretimEmriOzeti(db, ust))?.ustEmirId ?? null) {
    const oncekiler = (await adimliEmirAyrintisi(db, ust)).isEmirleri.map((i) => i.opNo).filter((opNo) => opNo < Math.min(...oplar));
    if (oncekiler.length > 0) return (await adimStatusu(db, { malzemeNo, opNo: Math.max(...oncekiler), uretimEmriId: ust })) === statuId;
  }
  return false;
}
