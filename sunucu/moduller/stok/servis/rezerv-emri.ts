import type { Db } from '#cekirdek/db.ts';
import { ACIK_EMIR_DURUMLARI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirDurumlari, emirlerinBirlesmisKollari } from '../../uretim-emirleri/disari.ts';
import { binde, bindenMetin, emirsizStatuPaylari, type EmirPayi } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import type { BakiyeHam } from '../sorgular.ts';
import { emirleriyle } from './kol-emri.ts';
import { emirNoDe, emirNoHaritasi } from './ortak.ts';

// Bakiye numeric(14,3) metni gibi üç haneli yazılır: serbest ve yolda bakiye satırıyla aynı biçimde döner.
export function ucHane(b: bigint): string {
  const [tam, kesir = ''] = bindenMetin(b).split('.');
  return `${tam}.${kesir.padEnd(3, '0')}`;
}
// Yoldaki teslim kaynağında ayrılmıştır (kart #1410): konumdaki satırlar serbest miktarla verilir, yoldaki ayrıca yazılır.
export async function konumdakiSerbest(db: Db, konumId: number): Promise<(BakiyeHam & { yolda: string })[]> {
  const yolda = await sorgular.konumdakiYoldaAyrilanlar(db, konumId);
  return (await emirleriyle(db, await sorgular.konumBakiyeleri(db, konumId))).flatMap((x) => {
    const y = binde(yolda.find((t) => t.malzemeId === x.malzemeId && t.partiId === x.partiId && t.statuId === x.statuId && t.kaliteDurumu === x.kaliteDurumu)?.miktar ?? '0');
    const serbest = binde(x.miktar) - y;
    return binde(x.miktar) > 0n ? [{ ...x, miktar: ucHane(serbest > 0n ? serbest : 0n), yolda: ucHane(y) }] : [];
  });
}
// 4700: açık emirlerin statülü serbest satırlardaki kendi parçası ve oradan yola çıkardığı. Üste birleşmiş kolun hareketi üst emrindir (4335).
type EmirNetleri = (satir: BakiyeHam, uretimEmriId: number) => { net: bigint; yolda: bigint };
async function emirNetleri(db: Db, malzemeler: readonly number[], emirler: readonly number[]): Promise<EmirNetleri> {
  const ust = new Map(emirler.map((id) => [id, id]));
  for (const [emir, kollar] of await emirlerinBirlesmisKollari(db, emirler)) for (const kol of kollar) ust.set(kol, emir);
  const anahtar = (x: { malzemeId: number; konumId: number; partiId: number | null; statuId: number | null }, emir: number): string =>
    [x.malzemeId, x.konumId, x.partiId, x.statuId, emir].join(':');
  const m = new Map<string, { net: bigint; yolda: bigint }>();
  for (const x of await sorgular.emirlerinSatirNetleri(db, malzemeler, [...ust.keys()])) {
    const a = anahtar(x, ust.get(x.uretimEmriId)!);
    const once = m.get(a) ?? { net: 0n, yolda: 0n };
    m.set(a, { net: once.net + binde(x.net), yolda: once.yolda + binde(x.yolda) });
  }
  return (satir, emir) => m.get(anahtar(satir, emir)) ?? { net: 0n, yolda: 0n };
}
// 4481 D2: partisinin emri olmayan statülü satır açık emirlerin rezervi kadar o emirlerin satırlarına bölünür; payın dağılımı bütün
// konumlardaki emirsiz satırlar üzerindendir (emirsizStatuPaylari). Kalan emirsiz kalır (rota dışı). Statüsüz ya da kalitesi serbest
// olmayan satır bölünmez: rezerv yalnız kullanılabilir stoğa girer. Yoldaki teslim önce kendi emrinin payından düşer (4700), yoksa başka emrin
// parçası onunmuş gibi görünür; satırın serbesti (yolda düşülmüş) payları sırayla karşılar.
// baskaYerde: emrin burada ürettiği parça emirsiz hareketle başka konuma gidince payı da oradaki satıra geçer; satır ürettiğinden az
// gösterir, eksik kısmın yeri yazılır. Emriyle taşınan parça orada kendi parçasıdır, buraya yazılmaz.
export interface RezervPayi { rezervPayi?: true; baskaYerde?: { konumKod: string; miktar: string }[] }
export async function emirsizSatirlariBol<T extends BakiyeHam & { yolda: string }>(db: Db, satirlar: readonly T[]): Promise<(T & RezervPayi)[]> {
  const aday = (x: BakiyeHam): boolean => x.uretimEmriId === null && x.statuId !== null && x.kaliteDurumu === 'serbest';
  const malzemeler = [...new Set(satirlar.filter(aday).map((x) => x.malzemeId))];
  if (malzemeler.length === 0) return [...satirlar];
  const rezervler = (await sorgular.rezerveler(db, malzemeler)).filter((r) => r.statuId !== null && binde(r.miktar) > 0n);
  const durumlar = await emirDurumlari(db, [...new Set(rezervler.map((r) => r.uretimEmriId))]);
  const acik = rezervler.filter((r) => (ACIK_EMIR_DURUMLARI as readonly string[]).includes(durumlar.get(r.uretimEmriId) ?? ''));
  if (acik.length === 0) return [...satirlar];
  const emirIdler = [...new Set(acik.map((r) => r.uretimEmriId))];
  const netler = await emirNetleri(db, [...new Set(acik.map((r) => r.malzemeId))], emirIdler);
  const paylar = new Map<number, EmirPayi[]>();
  const dagitilan: { yer: BakiyeHam; pay: EmirPayi }[] = [];
  for (const malzemeId of new Set(acik.map((r) => r.malzemeId))) {
    const hepsi = await emirleriyle(db, await sorgular.malzemeBakiyeleri(db, malzemeId));
    const butun = hepsi.filter(aday);
    // 4768: emrin (ve ona katılmış kolun) kendi lotundaki parça ayrılanını zaten karşılar; yalnız artanı emirsiz satırlarda pay olur. Açık
    // eksisi (teslim alınmadan sayılan) lottan henüz çıkmamış ama ayrılandan düşmüştür: lotun o kadarı ayrılanı karşılamaz.
    const kendiLotunda = (emirId: number, statuId: number | null): bigint => {
      const net = hepsi.filter((x) => x.statuId === statuId && x.kaliteDurumu === 'serbest').reduce((t, x) => {
        if (x.uretimEmriId === emirId) return t + binde(x.miktar);
        const eksi = x.partiId === null && binde(x.miktar) < 0n ? netler(x, emirId).net : 0n;
        return eksi < 0n ? t + eksi : t;
      }, 0n);
      return net > 0n ? net : 0n;
    };
    for (const statuId of new Set(acik.filter((r) => r.malzemeId === malzemeId).map((r) => r.statuId))) {
      const yerler = butun.filter((x) => x.statuId === statuId);
      const p = emirsizStatuPaylari(yerler.map((x) => ({ id: x.id, miktar: binde(x.miktar) })),
        acik.filter((r) => r.malzemeId === malzemeId && r.statuId === statuId).map((r) => ({ uretimEmriId: r.uretimEmriId, miktar: binde(r.miktar) - kendiLotunda(r.uretimEmriId, r.statuId) })),
        new Map(yerler.map((x) => [x.id, emirIdler.map((e) => ({ uretimEmriId: e, miktar: netler(x, e).net }))])));
      for (const yer of yerler) {
        const x = p.get(yer.id) ?? [];
        if (x.length > 0) paylar.set(yer.id, x);
        dagitilan.push(...x.map((pay) => ({ yer, pay })));
      }
    }
  }
  const baskaYerde = (x: BakiyeHam, emir: number): { konumKod: string; miktar: string }[] => {
    const m = new Map<string, bigint>();
    for (const { yer, pay } of dagitilan) {
      if (pay.uretimEmriId !== emir || yer.malzemeId !== x.malzemeId || yer.statuId !== x.statuId || yer.konumId === x.konumId) continue;
      const { net } = netler(yer, emir);
      const kayan = pay.miktar - (net > 0n ? net : 0n);
      if (kayan > 0n) m.set(yer.konumKod, (m.get(yer.konumKod) ?? 0n) + kayan);
    }
    return [...m].map(([konumKod, miktar]) => ({ konumKod, miktar: ucHane(miktar) }));
  };
  return satirlar.flatMap((x) => {
    const p = aday(x) ? paylar.get(x.id) : undefined;
    if (p === undefined) return [x];
    let serbest = binde(x.miktar);
    const emirli: (T & RezervPayi)[] = [];
    for (const pay of p) {
      const { net, yolda } = netler(x, pay.uretimEmriId);
      const kalan = pay.miktar - yolda;
      const m = kalan < serbest ? kalan : serbest;
      if (m <= 0n) continue;
      serbest -= m;
      const baska = m < net - yolda ? baskaYerde(x, pay.uretimEmriId) : [];
      emirli.push({ ...x, uretimEmriId: pay.uretimEmriId, miktar: ucHane(m), yolda: ucHane(0n), rezervPayi: true, ...(baska.length > 0 ? { baskaYerde: baska } : {}) });
    }
    return serbest > 0n || binde(x.yolda) > 0n ? [...emirli, { ...x, miktar: ucHane(serbest) }] : emirli;
  });
}
// 4716: emirsiz partinin statülü serbest satırları emirlere sepetteki gibi bölünür; `uretimEmriId` null olan pay hiçbir emre ayrılmamıştır. Teslim
// listesi, alma ve iş panosu aynı bölmeyi okur. Sorgu malzemeyle artar, emir ve konumla artmaz.
export interface EmirsizKaynak { malzemeId: number; statuId: number | null; konumId: number; partiId: number | null; serbest: string }
export type KaynakPaylari = (k: EmirsizKaynak) => { uretimEmriId: number | null; miktar: bigint }[];
export async function kaynakPaylari(db: Db, kaynaklar: readonly EmirsizKaynak[]): Promise<KaynakPaylari> {
  const anahtar = (x: Omit<EmirsizKaynak, 'serbest'>): string => [x.malzemeId, x.konumId, x.partiId, x.statuId].join(':');
  const serbestler = new Map(kaynaklar.map((k) => [anahtar(k), binde(k.serbest)]));
  const satirlar: (BakiyeHam & { yolda: string })[] = [];
  for (const malzemeId of new Set(kaynaklar.map((k) => k.malzemeId))) {
    for (const x of await sorgular.malzemeBakiyeleri(db, malzemeId)) {
      const serbest = x.kaliteDurumu === 'serbest' ? serbestler.get(anahtar(x)) : undefined;
      if (serbest !== undefined) satirlar.push({ ...x, miktar: ucHane(serbest), yolda: ucHane(binde(x.miktar) - serbest) });
    }
  }
  const paylar = new Map<string, { uretimEmriId: number | null; miktar: bigint }[]>();
  for (const x of await emirsizSatirlariBol(db, satirlar)) paylar.set(anahtar(x), [...(paylar.get(anahtar(x)) ?? []), { uretimEmriId: x.uretimEmriId, miktar: binde(x.miktar) }]);
  return (k) => paylar.get(anahtar(k)) ?? [];
}

export const TESLIM_EMIR_SECIMI = 'Bu parça emirlere ayrılmış; hangi emir için gönderildiğini seçin.';
// 4494 D1: emri verilmeden gönderilen satırın emri, ekranın gösterdiği bölmeyle (emirsizSatirlariBol) bulunur: satırın emirsiz kalanı
// (rezervden artan) emirsiz gider; miktar kalanı aşarsa ve payı yeten tek emir varsa o emir yazılır; yoksa emir uydurulmaz, seçim döner.
// Gövdede emir verilmişse (Risk U1, Test tur 3): o emrin satırda payı varsa miktar payını aşamaz (seçim döner); payı yoksa satırın emirsiz
// kalanını aşamaz; 4700: payı yola çıktığı için bitmişse sınırı burada söylenir, çünkü rezervi yoldakini de sayar. Satırda hiç pay
// yoksa (rezervsiz stok) bugünkü gibi geçer. Yalnız statülü, serbest, partisi emirsiz satır; ötekiler null.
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
    if (!emirler.includes(t.uretimEmriId)) {
      const { yolda } = (await emirNetleri(db, [t.malzemeId], [t.uretimEmriId]))(satirlar[0]!, t.uretimEmriId);
      return yolda > 0n && t.miktar > kalan ? secim() : null;
    }
    return t.miktar <= pay(t.uretimEmriId) ? { tur: 'emir', uretimEmriId: t.uretimEmriId } : secim();
  }
  if (t.miktar <= kalan) return { tur: 'emirsiz' };
  if (emirler.length === 1 && t.miktar <= pay(emirler[0]!)) return { tur: 'emir', uretimEmriId: emirler[0]! };
  return secim();
}
