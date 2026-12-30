// 5702: malzeme etiketinin iş bağı, ayrılanı ve asıl lotu. Okumalar topludur; yetki denetlemez.
import type { Db } from '#cekirdek/db.ts';
import { parcaninEmirleriAyri } from '../../uretim-emirleri/disari.ts';
import { islenmemisinIsleri, uretimdeKalanlar, URETIM_YERLERI } from '../etiket-hammadde-kurallar.ts';
import { binde } from '../kurallar/ortak.ts';
import * as sorgular from '../sorgular.ts';
import { acikRezerveSatirlari } from './rezerve.ts';

// Lotun işleri; ayırma bağ değildir. islenmemis: işe verilip ne işlenen ne dönen kısmın işleri, kalaniIssiz: üretimde bundan fazlası duruyor.
// islenmis: lotu işleyen işler. uretimEmriId: lotun kaydındaki iş (üretim lotu, biten parça).
export interface LotIsleri { islenmemis: number[]; kalaniIssiz: boolean; islenmis: number[]; uretimEmriId: number | null }
export async function lotlarinIsleri(db: Db, partiIdler: readonly number[]): Promise<Map<number, LotIsleri>> {
  if (partiIdler.length === 0) return new Map();
  const net = uretimdeKalanlar(await sorgular.lotlarinVerisHareketleri(db, partiIdler, URETIM_YERLERI));
  const aile = await parcaninEmirleriAyri(db, [...new Set(net.map((n) => n.emirId))]);
  const isleyenler = await sorgular.lotlariIsleyenler(db, partiIdler);
  return new Map((await sorgular.lotlarinKendiIsi(db, partiIdler, URETIM_YERLERI)).map((l) => {
    const { isler, kalaniIssiz } = islenmemisinIsleri(net.filter((n) => n.partiId === l.partiId), aile, binde(l.bakiye));
    return [l.partiId, { islenmemis: isler, kalaniIssiz, islenmis: isleyenler.filter((x) => x.partiId === l.partiId).map((x) => x.emirId), uretimEmriId: l.uretimEmriId }];
  }));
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
