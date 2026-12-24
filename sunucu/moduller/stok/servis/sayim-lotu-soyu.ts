import type { Db } from '#cekirdek/db.ts';
import { emirAdimlari, type LotSoyuBagi } from '../../uretim-emirleri/disari.ts';
import { binde } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { bolunenSayildiMi, type AdimCiktisi } from '../uretim-lotu-kurallar.ts';
import { adimParcasi } from './dis-akis.ts';
import { adimBilgileri } from './uretim.ts';

// Eksi sayımın lot sınırı: üretim emirleri kart başına sayımı bilir, soyu ve bölünen parçanın hâlini stok bilir (salt okunur). Lot numarasızsa
// null: sınır uygulanmaz. Bölünen parçanın adımdan geçip geçmediği statüden okunur; adım çıktıları yalnız bölme varsa okunur.
export interface SayimLotuSoyuIstegi { uretimEmriId: number; isEmriId: number; lotId: number; kartlar: readonly number[] }
export async function sayimLotuSoyu(db: Db, g: SayimLotuSoyuIstegi): Promise<LotSoyuBagi[] | null> {
  const satirlar = await sorgular.sayimLotuSoyu(db, g.lotId, g.kartlar);
  if (satirlar.length === 0) return null;
  const baglar = satirlar.filter((b) => b.id !== null);
  const ciktilar = baglar.some((b) => b.tur === 'bolme') ? await adimCiktilari(db, g.uretimEmriId, g.isEmriId) : [];
  return baglar.map((b): LotSoyuBagi => {
    if (b.tur !== 'bolme') return { tur: b.tur, ust: b.ust, alt: b.alt };
    const h = b.malzemeId === null ? null : bolunenSayildiMi(ciktilar, { malzemeId: b.malzemeId, statuId: b.statuId, islenmemis: b.malzemeId === b.altMalzemeId && b.statuId === null });
    return { tur: 'bolme', ust: b.ust, alt: b.alt, adet: b.adet, sayildi: h, kararBekliyordu: h !== false && b.kaliteDurumu === 'karar_bekliyor' && ciktilar.some((c) => c.kendisi && c.malzemeId === b.malzemeId && c.statuId === b.statuId) };
  });
}

// Emrin adımlarının çıktıları: sayan, verilen adımdan geçmiş parçadır (adımın kendisi ya da sonrası).
async function adimCiktilari(db: Db, uretimEmriId: number, isEmriId: number): Promise<AdimCiktisi[]> {
  const adimlar = await emirAdimlari(db, [uretimEmriId]);
  const opNo = adimlar.find((a) => a.isEmriId === isEmriId)?.opNo;
  const bilgiler = await adimBilgileri(db, adimlar.map((a) => a.isEmriId));
  const ciktilar: AdimCiktisi[] = [];
  for (const a of adimlar) {
    const p = await adimParcasi(db, uretimEmriId, a.isEmriId, binde('1'));
    if (p === null) continue;
    const kendisi = a.isEmriId === isEmriId;
    ciktilar.push({ malzemeId: p.malzemeId, statuId: p.statuId, kendisi, gecmis: kendisi || (opNo !== undefined && (bilgiler.get(a.isEmriId)?.oncekiOpNolari.includes(opNo) ?? false)) });
  }
  return ciktilar;
}
