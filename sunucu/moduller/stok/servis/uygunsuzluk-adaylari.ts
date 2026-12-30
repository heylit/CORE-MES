import type { Db } from '#cekirdek/db.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { binde } from '../kurallar.ts';
import type { RedYeri } from '../red-paylari-kurallar.ts';
import { kaliteLotu } from '../uretim-lotu-kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { emirYerleri } from './parca-yeri.ts';
import { statuler } from './uretim.ts';

// 5385: uygunsuzluğun etkileyebileceği lot satırları: lot, adım, yer ve hâl başına. Salt okur; çağıran lotları önce kilitler.

// statuAdi: işlenmemişte null. yolda: miktarın yoldaki teslime ayrılmış bölümü. hatali: ayrılmış hatalı parçanın lotu, kararını
// hatalı parça kaydında bekliyor.
export interface UygunsuzlukAdayi extends RedYeri { partiId: number; hatali: boolean; malzemeId: number; statuAdi: string | null; konum: string; kalite: KaliteDurumu; miktar: bigint; yolda: bigint }

// Ayrılmış hatalı parçanın lotlarından kararı verilmemiş olanlar.
export async function karariBekleyenHataliLotlar(db: Db, partiIdler: readonly number[]): Promise<ReadonlySet<number>> {
  if (partiIdler.length === 0) return new Set();
  return new Set((await sorgular.partilerinUretimLotlari(db, partiIdler)).filter((l) => kaliteLotu(l.lotNo, l.kaliteKarari) === 'kalitede').map((l) => l.partiId));
}
const statuAdlari = async (db: Db, satirlar: readonly { statuId: number | null }[]): Promise<(statuId: number | null) => string | null> => {
  const adlar = satirlar.every((s) => s.statuId === null) ? new Map<number, string>() : new Map((await statuler(db)).statuler.map((s) => [s.id, s.ad]));
  return (statuId) => (statuId === null ? null : adlar.get(statuId) ?? 'İşlenmiş');
};
export async function uygunsuzlukAdaylari(db: Db, partiIdler: readonly number[]): Promise<UygunsuzlukAdayi[]> {
  if (partiIdler.length === 0) return [];
  const satirlar = await sorgular.partilerinSatirlari(db, partiIdler), hatalilar = await karariBekleyenHataliLotlar(db, partiIdler);
  const adi = await statuAdlari(db, satirlar);
  return satirlar.map((s) => ({
    ...s, statuAdi: adi(s.statuId), miktar: binde(s.miktar), yolda: binde(s.yolda), hatali: hatalilar.has(s.partiId),
  }));
}

// Üretimdeki parça hammaddesinin lotunda durur; emrin payı kadarı, emir başına ayrı satırdır. İşlenmemiş malzeme hangi ürüne gideceği belli olmadığından
// gelmez. Emrin üretim lotundaki işlenmiş parça da gelir; bitmiş ürünün lotu kendi numarasıyla bulunur.
export interface UretimdekiAday extends UygunsuzlukAdayi { uretimEmriId: number }
export async function uretimdekiAdaylar(db: Db, emirIdler: readonly number[]): Promise<UretimdekiAday[]> {
  const islenmis = [...(await emirYerleri(db, emirIdler)).values()].flat().filter((y) => y.statuId !== null && !y.hataliPayi);
  const isinLotlari = [...new Set(islenmis.flatMap((y) => (y.emirsizLot || y.partiId === null ? [] : [y.partiId])))];
  const uretimLotu = new Map((isinLotlari.length === 0 ? [] : await sorgular.partilerinUretimLotlari(db, isinLotlari)).map((l) => [l.partiId, l.lotNo]));
  const satirlar = islenmis.filter((y) => y.emirsizLot || (y.partiId !== null && y.lotNo !== null && uretimLotu.get(y.partiId) === y.lotNo));
  const adi = await statuAdlari(db, satirlar);
  return satirlar.flatMap((y) => (y.partiId === null ? [] : [{
    partiId: y.partiId, konumId: y.konumId, statuId: y.statuId, malzemeId: y.malzemeId, kalite: y.kalite, konum: y.yer, uretimEmriId: y.uretimEmriId,
    statuAdi: adi(y.statuId), miktar: binde(y.miktar), yolda: binde(y.yolda), hatali: false,
  }]));
}
