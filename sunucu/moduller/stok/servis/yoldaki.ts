import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { YOLDAKI_NE_YAPMALI, binde, bindenMetin, serbestMiktarEngeli } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import type { HareketHam } from '../sorgular/depo/sorgular.ts';
import { siraliKilitle } from './ortak.ts';

// Yoldaki teslime ayrılan parça (Denetim #35) geri alma ve düzeltmeyle de yerinden gitmez; giderse teslim alınamaz. Ölçü işlemin
// satırdaki net etkisidir: ara hâl ve azalmayan satır ret vermez, eksi onayı da açmaz.
export interface SatirFarki { malzemeId: number; konumId: number; partiId: number | null; statuId: number | null; kaliteDurumu: KaliteDurumu; fark: bigint }

const anahtar = (x: SatirFarki): string => [x.malzemeId, x.konumId, x.partiId, x.statuId, x.kaliteDurumu].join('|');
export const okunan = async (db: Db, x: SatirFarki): Promise<string> => (await sorgular.bakiyeKilitle(db, x.malzemeId, x.konumId, x.partiId, x.statuId, x.kaliteDurumu))?.miktar ?? '0';

export function netFarklar(farklar: readonly SatirFarki[]): SatirFarki[] {
  const t = new Map<string, SatirFarki>();
  for (const x of farklar) t.set(anahtar(x), { ...x, fark: x.fark + (t.get(anahtar(x))?.fark ?? 0n) });
  return [...t.values()];
}
async function engeli(db: Db, x: SatirFarki, onceki: string): Promise<string | null> {
  if (x.fark >= 0n) return null;
  const yolda = await sorgular.yoldaAyrilan(db, x.malzemeId, x.konumId, x.partiId, x.statuId, x.kaliteDurumu);
  if (binde(yolda) <= 0n) return null;
  const engel = serbestMiktarEngeli(onceki, yolda, bindenMetin(-x.fark), `yoldaki teslime ayrılmış${YOLDAKI_NE_YAPMALI}`);
  if (engel === null) return null;
  const yer = (await sorgular.konumBul(db, x.konumId))?.kod;
  return yer === undefined ? engel : engel.replace(/^Burada/, `${yer} yerinde`);
}

// Hareketin ters çevrilmesi: hedefinden düşer, kaynağına döner. Lot devrinde hedef lot ayrıdır.
export function tersFarklari(h: HareketHam): SatirFarki[] {
  const miktar = binde(h.miktar);
  return [
    ...(h.hedefKonumId === null ? [] : [{ malzemeId: h.malzemeId, konumId: h.hedefKonumId, partiId: h.hedefPartiId ?? h.partiId, statuId: h.hedefStatuId, kaliteDurumu: h.hedefKaliteDurumu ?? 'serbest' as const, fark: -miktar }]),
    ...(h.kaynakKonumId === null ? [] : [{ malzemeId: h.malzemeId, konumId: h.kaynakKonumId, partiId: h.partiId, statuId: h.kaynakStatuId, kaliteDurumu: h.kaynakKaliteDurumu ?? 'serbest' as const, fark: miktar }]),
  ];
}
// İşlemden önce, bilinen net etkiyle. Hiçbir satırı azaltmayan işlem (çıkışın geri alınması) kilit almaz: iadenin kilit sırası değişmez.
export async function yoldakiEngeli(db: Db, farklar: readonly SatirFarki[]): Promise<string | null> {
  const satirlar = netFarklar(farklar);
  if (satirlar.every((x) => x.fark >= 0n)) return null;
  await siraliKilitle(db, ...satirlar);
  for (const x of satirlar) {
    const engel = await engeli(db, x, await okunan(db, x));
    if (engel !== null) return engel;
  }
  return null;
}
export async function yoldakiniKoru(db: Db, farklar: readonly SatirFarki[]): Promise<void> {
  const engel = await yoldakiEngeli(db, farklar);
  if (engel !== null) throw cakisma(engel);
}
// Net etkisi ancak yazılınca bilinen işlem: satırların önceki miktarı okunur, dönen işlev sonda gerçek değişime bakar.
export async function yoldakiniSondaKoru(db: Db, farklar: readonly SatirFarki[]): Promise<() => Promise<void>> {
  const satirlar = netFarklar(farklar);
  await siraliKilitle(db, ...satirlar);
  const oncekiler: string[] = [];
  for (const x of satirlar) oncekiler.push(await okunan(db, x));
  return async () => {
    for (const [i, x] of satirlar.entries()) {
      const engel = await engeli(db, { ...x, fark: binde(await okunan(db, x)) - binde(oncekiler[i]!) }, oncekiler[i]!);
      if (engel !== null) throw cakisma(engel);
    }
  };
}
