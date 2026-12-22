import type { Db } from '#cekirdek/db.ts';
import { emirMalzemeleri, emrinBirlesmisKollari } from '../../uretim-emirleri/disari.ts';
import { binde, lotlariSec, type LotSecimi } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import type { RefakatPartisiHam } from '../sorgular.ts';
import { hurdaLotuMu, karantinaLotuMu } from '../uretim-lotu-kurallar.ts';
import { kartPaylari, numarasizLotluKart } from './kart-payi.ts';
import { refakatPartileriCevir } from './refakat.ts';

// 4706: kart okutulmadan başlayan işin lotunu istasyondaki stok söyler. Aday, emrin açık ve birleşmemiş kartlarından malzemesi bu
// konumda duranlardır; başka emrin kartı aday olmaz. Numarasız kart mal kabul lotunu başka emirlerle paylaşabilir: yalnız kendi emrinin
// payı buradaysa adaydır (4703).
export async function istasyondakiKartlar(db: Db, emirler: number[], istasyonId: number, konumId: number): Promise<RefakatPartisiHam[]> {
  const acik = (await sorgular.emirlerinRefakatPartileri(db, emirler)).filter((r) => r.durum === 'acik' && r.birlestigiRefakatPartisiId === null
    && (r.uretimLotNo === null || (!karantinaLotuMu(r.uretimLotNo) && !hurdaLotuMu(r.uretimLotNo))));
  if (acik.length === 0) return [];
  const satirli = await sorgular.istasyondaSatiriOlanKartlar(db, acik.map((r) => r.id), istasyonId);
  const ciktili = new Set(await sorgular.konumdakiPartiliKartlar(db, acik.map((r) => r.id), konumId));
  const lotsuz = new Set(await sorgular.konumaLotsuzGelenKartlar(db, acik.map((r) => r.id), konumId));
  const burada: RefakatPartisiHam[] = [];
  for (const r of acik) {
    if (ciktili.has(r.id) || lotsuz.has(r.id) || (satirli.has(r.id) && numarasizLotluKart(r) && await payiBurada(db, r, konumId))) burada.push(r);
  }
  if (burada.length > 0 || acik.length !== 1) return burada;
  // Kartsız sayılmış parça emrin kendi partisindedir, kart taşımaz; emrin tek kartı varsa o karttan üretilmiştir.
  return await sorgular.emrinKartsizPartisiKonumda(db, emirler, konumId) ? acik : [];
}
async function payiBurada(db: Db, r: RefakatPartisiHam & { partiId: number }, konumId: number): Promise<boolean> {
  const paylar = await kartPaylari(db, r);
  for (const b of await sorgular.lotBakiyeleri(db, r.partiId)) {
    if (b.konumId !== konumId || b.malzemeId !== r.malzemeId) continue;
    const serbest = binde(b.miktar) - binde(await sorgular.yoldaAyrilan(db, r.malzemeId, konumId, r.partiId, b.statuId, b.kaliteDurumu));
    if ((paylar(b, serbest)?.pay ?? serbest) > 0n) return true;
  }
  return false;
}

// Bölünmüş kolun kendi kartı istasyonda yoksa üst emrin kartıyla çalışılır (okutmada da geçerli).
export async function baslatmaLotlari(db: Db, uretimEmriId: number, istasyonId: number, tasinanMalzeme: number | null): Promise<LotSecimi> {
  const konumId = await sorgular.istasyonKonumu(db, istasyonId);
  if (konumId === null) return { tekler: [], belirsiz: [] };
  let burada = await istasyondakiKartlar(db, [uretimEmriId, ...await emrinBirlesmisKollari(db, uretimEmriId)], istasyonId, konumId);
  if (burada.length === 0) {
    const ustEmirId = (await emirMalzemeleri(db, [uretimEmriId])).get(uretimEmriId)?.ustEmirId ?? null;
    const malzemeler = ustEmirId === null ? null : await emirMalzemeleri(db, [uretimEmriId, ustEmirId]);
    if (ustEmirId !== null && malzemeler?.get(ustEmirId)?.malzemeNo === malzemeler?.get(uretimEmriId)?.malzemeNo) burada = await istasyondakiKartlar(db, [ustEmirId], istasyonId, konumId);
  }
  return lotlariSec(burada, tasinanMalzeme);
}
export const lotAdlari = async (db: Db, kartlar: readonly { id: number }[]): Promise<string[]> =>
  (await refakatPartileriCevir(db, await sorgular.refakatPartileriBul(db, kartlar.map((k) => k.id)))).map((r) => r.etiket);
