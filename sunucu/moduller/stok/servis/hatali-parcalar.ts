import type { Db } from '#cekirdek/db.ts';
import { ISTASYON_ETIKETI_EN_COK, type HataliEtiketHali, type IstasyonHataliParcasi } from '#paylasilan/sozlesme/stok.ts';
import type { HataliKaydiOzeti } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirlerinAdimIstasyonlari, emrinBirlesmisKollari, hataliKayitlari, istasyonunBekleyenHatalilari } from '../../uretim-emirleri/disari.ts';
import { istasyonHatalilari, teslimBekliyorMu } from '../malzeme-karti-kurallar.ts';

// Hatalı etiketi basıldı mı: baskı defteri ve kuralı Etiket Merkezi'nindir, kablolamayla okunur. Bağsız süreçte hal bilinmez.
export type HataliEtiketHaliCozucusu = (db: Db, kayitlar: readonly HataliKaydiOzeti[]) => Promise<ReadonlyMap<number, HataliEtiketHali>>;
let etiketHalleri: HataliEtiketHaliCozucusu = async () => new Map();
export function hataliEtiketHaliCozucusuKaydet(c: HataliEtiketHaliCozucusu): void { etiketHalleri = c; }

// 5346 D5: terminalin "Hatalı parçalar" bölümü. Kayıt, ayrıldığı adımın istasyonunda görünür.
export async function istasyondakiHatalilar(db: Db, istasyonId: number, uretimEmriId: number): Promise<IstasyonHataliParcasi[]> {
  const kayitlar = new Map<number, HataliKaydiOzeti>();
  for (const emirId of [uretimEmriId, ...await emrinBirlesmisKollari(db, uretimEmriId)]) for (const k of await hataliKayitlari(db, { acik: false, emirId })) kayitlar.set(k.id, k);
  if (kayitlar.size === 0) return [];
  const hepsi = [...kayitlar.values()];
  const adimlar = [...(await emirlerinAdimIstasyonlari(db, hepsi.map((k) => k.uretimEmri.id))).values()].flatMap((e) => e.adimlar);
  const buradaki = new Set(adimlar.filter((a) => a.istasyon?.id === istasyonId).map((a) => a.id));
  // Bölünen kaydın hali kardeşlerine bağlıdır: hal bütün kayıtlardan okunur, istasyon sonra süzülür.
  return istasyonHatalilari(hepsi, buradaki, await etiketHalleri(db, hepsi)).slice(0, ISTASYON_ETIKETI_EN_COK);
}

export async function teslimBekleyenHatalilar(db: Db, istasyonId: number): Promise<IstasyonHataliParcasi[]> {
  const kayitlar = await istasyonunBekleyenHatalilari(db, istasyonId);
  return kayitlar.length === 0 ? [] : istasyonHatalilari(kayitlar, new Set(kayitlar.map((k) => k.isEmri.id)), await etiketHalleri(db, kayitlar)).filter(teslimBekliyorMu);
}
