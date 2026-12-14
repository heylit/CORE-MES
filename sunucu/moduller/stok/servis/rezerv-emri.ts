import type { Db } from '#cekirdek/db.ts';
import { ACIK_EMIR_DURUMLARI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirDurumlari } from '../../uretim-emirleri/disari.ts';
import { binde, bindenMetin, emirsizStatuPaylari } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import type { BakiyeHam } from '../sorgular.ts';
import { emirNoDe, emirNoHaritasi } from './ortak.ts';

// Bakiye numeric(14,3) metni gibi üç haneli yazılır: serbest ve yolda bakiye satırıyla aynı biçimde döner.
export function ucHane(b: bigint): string {
  const [tam, kesir = ''] = bindenMetin(b).split('.');
  return `${tam}.${kesir.padEnd(3, '0')}`;
}
// Yoldaki teslim kaynağında ayrılmıştır (kart #1410): konumdaki satırlar serbest miktarla verilir, yoldaki ayrıca yazılır.
export async function konumdakiSerbest(db: Db, konumId: number): Promise<(BakiyeHam & { yolda: string })[]> {
  const yolda = await sorgular.konumdakiYoldaAyrilanlar(db, konumId);
  return (await sorgular.konumBakiyeleri(db, konumId)).flatMap((x) => {
    const y = binde(yolda.find((t) => t.malzemeId === x.malzemeId && t.partiId === x.partiId && t.statuId === x.statuId && t.kaliteDurumu === x.kaliteDurumu)?.miktar ?? '0');
    const serbest = binde(x.miktar) - y;
    return binde(x.miktar) > 0n ? [{ ...x, miktar: ucHane(serbest > 0n ? serbest : 0n), yolda: ucHane(y) }] : [];
  });
}
// 4481 D2: partisinin emri olmayan statülü satır açık emirlerin rezervi kadar o emirlerin satırlarına bölünür; payın dağılımı bütün
// konumlardaki emirsiz satırlar üzerindendir (emirsizStatuPaylari). Kalan emirsiz kalır (rota dışı). Statüsüz ya da kalitesi serbest
// olmayan satır bölünmez: rezerv yalnız kullanılabilir stoğa girer. Satırın serbesti (yolda düşülmüş) payları sırayla karşılar.
export async function emirsizSatirlariBol<T extends BakiyeHam & { yolda: string }>(db: Db, satirlar: readonly T[]): Promise<(T & { rezervPayi?: true })[]> {
  const aday = (x: BakiyeHam): boolean => x.uretimEmriId === null && x.statuId !== null && x.kaliteDurumu === 'serbest';
  const malzemeler = [...new Set(satirlar.filter(aday).map((x) => x.malzemeId))];
  if (malzemeler.length === 0) return [...satirlar];
  const rezervler = (await sorgular.rezerveler(db, malzemeler)).filter((r) => r.statuId !== null && binde(r.miktar) > 0n);
  const durumlar = await emirDurumlari(db, [...new Set(rezervler.map((r) => r.uretimEmriId))]);
  const acik = rezervler.filter((r) => (ACIK_EMIR_DURUMLARI as readonly string[]).includes(durumlar.get(r.uretimEmriId) ?? ''));
  if (acik.length === 0) return [...satirlar];
  const paylar = new Map<number, { uretimEmriId: number; miktar: bigint }[]>();
  for (const malzemeId of new Set(acik.map((r) => r.malzemeId))) {
    const butun = (await sorgular.malzemeBakiyeleri(db, malzemeId)).filter(aday);
    for (const statuId of new Set(acik.filter((r) => r.malzemeId === malzemeId).map((r) => r.statuId))) {
      const p = emirsizStatuPaylari(butun.filter((x) => x.statuId === statuId).map((x) => ({ id: x.id, miktar: binde(x.miktar) })),
        acik.filter((r) => r.malzemeId === malzemeId && r.statuId === statuId).map((r) => ({ uretimEmriId: r.uretimEmriId, miktar: binde(r.miktar) })));
      for (const [id, x] of p) paylar.set(id, x);
    }
  }
  return satirlar.flatMap((x) => {
    const p = aday(x) ? paylar.get(x.id) : undefined;
    if (p === undefined) return [x];
    let serbest = binde(x.miktar);
    const emirli: (T & { rezervPayi: true })[] = [];
    for (const pay of p) {
      const m = pay.miktar < serbest ? pay.miktar : serbest;
      if (m <= 0n) continue;
      serbest -= m;
      emirli.push({ ...x, uretimEmriId: pay.uretimEmriId, miktar: ucHane(m), yolda: ucHane(0n), rezervPayi: true });
    }
    return serbest > 0n || binde(x.yolda) > 0n ? [...emirli, { ...x, miktar: ucHane(serbest) }] : emirli;
  });
}

export const TESLIM_EMIR_SECIMI = 'Bu parça emirlere ayrılmış; hangi emir için gönderildiğini seçin.';
// 4494 D1: emri verilmeden gönderilen satırın emri, ekranın gösterdiği bölmeyle (emirsizSatirlariBol) bulunur: satırın emirsiz kalanı
// (rezervden artan) emirsiz gider; miktar kalanı aşarsa ve payı yeten tek emir varsa o emir yazılır; yoksa emir uydurulmaz, seçim döner.
// Gövdede emir verilmişse (Risk U1, Test tur 3): o emrin satırda payı varsa miktar payını aşamaz (seçim döner); payı yoksa satırın emirsiz
// kalanını aşamaz. Satırda hiç pay yoksa (rezervsiz stok) bugünkü gibi geçer. Yalnız statülü, serbest, partisi emirsiz satır; ötekiler null.
export type TeslimEmriSonucu = { tur: 'emir'; uretimEmriId: number } | { tur: 'emirsiz' } | { tur: 'secim'; secenekler: { uretimEmriId: number; emirNo: string | null; pay: string }[]; emirsizKalan: string };
export async function teslimEmriCoz(
  db: Db, t: { malzemeId: number; konumId: number; partiId: number | null; statuId: number | null; kalite: string; miktar: bigint; uretimEmriId: number | null },
): Promise<TeslimEmriSonucu | null> {
  if (t.statuId === null || t.kalite !== 'serbest') return null;
  const ayni = (x: BakiyeHam): boolean => x.malzemeId === t.malzemeId && x.partiId === t.partiId && x.statuId === t.statuId && x.kaliteDurumu === 'serbest';
  const satirlar = (await konumdakiSerbest(db, t.konumId)).filter(ayni);
  if (satirlar.length === 0 || satirlar.some((x) => x.uretimEmriId !== null)) return null;
  const bolum = await emirsizSatirlariBol(db, satirlar);
  const paylar = bolum.filter((x) => x.rezervPayi === true && x.uretimEmriId !== null);
  if (paylar.length === 0) return null;
  const kalan = bolum.filter((x) => x.rezervPayi !== true).reduce((s, x) => s + binde(x.miktar), 0n);
  const pay = (id: number): bigint => paylar.filter((x) => x.uretimEmriId === id).reduce((s, x) => s + binde(x.miktar), 0n);
  const emirler = [...new Set(paylar.map((x) => x.uretimEmriId!))];
  const secim = async (): Promise<TeslimEmriSonucu> => {
    const nolar = await emirNoHaritasi(db, emirler);
    return { tur: 'secim', secenekler: emirler.map((id) => ({ uretimEmriId: id, emirNo: emirNoDe(nolar, id), pay: ucHane(pay(id)) })), emirsizKalan: ucHane(kalan) };
  };
  // Payı olmayan emir için sınır satırın emirsiz kalanıdır; onu bugünkü rezerveyiAsmasin aynı sonuçla (başka emre ayrılan) söyler.
  if (t.uretimEmriId !== null) {
    if (!emirler.includes(t.uretimEmriId)) return null;
    return t.miktar <= pay(t.uretimEmriId) ? { tur: 'emir', uretimEmriId: t.uretimEmriId } : secim();
  }
  if (t.miktar <= kalan) return { tur: 'emirsiz' };
  if (emirler.length === 1 && t.miktar <= pay(emirler[0]!)) return { tur: 'emir', uretimEmriId: emirler[0]! };
  return secim();
}
