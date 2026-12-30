// 5702: malzeme etiketinin iş bağı, ayrılanı ve asıl lotu. Okumalar topludur; yetki denetlemez.
import type { Db } from '#cekirdek/db.ts';
import { uretimdeKalanlar, URETIM_YERLERI } from '../etiket-hammadde-kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { acikRezerveSatirlari } from './rezerve.ts';

// Lotun verilip dönmediği işler, lot başına; hiçbir işte olmayan lot haritada yoktur. Ayırma bağ değildir.
export async function lotlarinIsleri(db: Db, partiIdler: readonly number[]): Promise<Map<number, number[]>> {
  const sonuc = new Map<number, number[]>();
  if (partiIdler.length === 0) return sonuc;
  const istenen = new Set(partiIdler);
  for (const v of uretimdeKalanlar(await sorgular.lotlarinVerisHareketleri(db, [...istenen], URETIM_YERLERI))) {
    if (istenen.has(v.partiId) && v.miktar > 0n) sonuc.set(v.partiId, [...sonuc.get(v.partiId) ?? [], v.emirId]);
  }
  return sonuc;
}

// Malzemenin açık işlere ayrılmış, henüz işlenmemiş (statüsüz) miktarı, iş iş. Statülü ayırma verilmiş sayılır (ihtiyacaVerilen).
export interface EtiketAyrilani { emirId: number; emirNo: string | null; miktar: string }
export async function malzemelerinAyrilanlari(db: Db, malzemeIdler: readonly number[]): Promise<Map<number, EtiketAyrilani[]>> {
  const sonuc = new Map<number, EtiketAyrilani[]>();
  if (malzemeIdler.length === 0) return sonuc;
  for (const r of await acikRezerveSatirlari(db, malzemeIdler)) {
    if (r.statuId === null) sonuc.set(r.malzemeId, [...sonuc.get(r.malzemeId) ?? [], { emirId: r.uretimEmriId, emirNo: r.emirNo, miktar: r.miktar }]);
  }
  return sonuc;
}

export async function iadelerinAsilLotlari(db: Db, partiIdler: readonly number[]): Promise<Map<number, string>> {
  return partiIdler.length === 0 ? new Map() : new Map((await sorgular.iadelerinAsilLotlari(db, partiIdler)).map((r) => [r.iadePartiId, r.lotNo]));
}
