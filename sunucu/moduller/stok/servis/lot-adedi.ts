import type { Db } from '#cekirdek/db.ts';
import { emirAdimlari, uretimEmriOzeti } from '../../uretim-emirleri/disari.ts';
import { binde, bolunenLotAdedi } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import type { RefakatPartisiHam } from '../sorgular.ts';
import { topluOkumaKapsaminda } from './adim-okumasi.ts';
import { adimlariHazirla } from './adim-plani.ts';
import { adimParcasi, adimParcasiBirimi } from './dis-akis.ts';
import { emirBrutu } from './refakat.ts';

// 4736: bölünen üretim lotunun adedi. Parça hangi adımdan çıktıysa miktarı o adımın parçasıyla, işlenmemiş malzemede reçeteyle adede çevrilir.
interface AdimParcasi { malzemeId: number; statuId: number | null; adetBasina: number }
async function adimParcalari(db: Db, uretimEmriId: number): Promise<AdimParcasi[]> {
  const parcalar: AdimParcasi[] = [];
  for (const a of await emirAdimlari(db, [uretimEmriId])) {
    const p = await adimParcasi(db, uretimEmriId, a.isEmriId, binde('1'));
    if (p !== null && p.miktar > 0n) parcalar.push({ malzemeId: p.malzemeId, statuId: p.statuId, adetBasina: Number(p.miktar) / 1000 });
  }
  return parcalar;
}

export async function ayrilanAdet(db: Db, ust: RefakatPartisiHam, s: { malzemeId: number; statuId: number | null; miktar: string }, uretimEmriId: number = ust.uretimEmriId): Promise<number | null> {
  // Hammaddenin reçetesi lotun gideceği işten okunur: partilere dağıtılmış işin kendi adedi kalmaz.
  const e = await uretimEmriOzeti(db, uretimEmriId);
  if (e === null || e.adet <= 0) return null;
  const brut = s.statuId === null ? await emirBrutu(db, uretimEmriId, s.malzemeId) : null;
  const adetBasina = brut !== null ? brut / e.adet : (await adimParcalari(db, ust.uretimEmriId)).find((p) => p.malzemeId === s.malzemeId && p.statuId === s.statuId)?.adetBasina ?? null;
  return bolunenLotAdedi({ ustKalan: (await sorgular.lotKalanAdetleri(db, [ust.id])).get(ust.id) ?? null, miktar: s.miktar, adetBasina });
}

// Emirlerin adımlarından çıkan parçaların hâli ve adet başına miktarı, emir emir; adımlar tek seferde okunur.
export const cikanParcaBirimleri = (db: Db, emirler: readonly number[]): Promise<Map<number, AdimParcasi[]>> => topluOkumaKapsaminda(db, async () => {
  const adimlar = await emirAdimlari(db, emirler), sonuc = new Map<number, AdimParcasi[]>();
  await adimlariHazirla(db, adimlar.map((a) => a.isEmriId));
  for (const a of adimlar) {
    const p = await adimParcasiBirimi(db, a.uretimEmriId, a.isEmriId);
    // Bin adetten okunur: adet başına küçük miktar yuvarlanınca birim kayar.
    const adetBasina = p === null ? 0 : Number(p.miktari(binde('1000'))) / 1_000_000;
    if (p !== null && adetBasina > 0) sonuc.set(a.uretimEmriId, [...sonuc.get(a.uretimEmriId) ?? [], { malzemeId: p.malzemeId, statuId: p.statuId, adetBasina }]);
  }
  return sonuc;
});
