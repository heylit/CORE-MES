// 5459: hem bizim hem müşterinin malı olabilen kartta sahip partidedir. Satırı olmayan parti bizimdir ya da sahibini kartı söyler.
import type { Db } from '#cekirdek/db.ts';
import { cakisma, dogrulama } from '#cekirdek/hata.ts';
import { kartSahiplikleri, malzemeOzetleri, musteriKartlari, type KartSahipligi } from '../../malzemeler/disari.ts';
import { firmaOzeti } from '../../musteri-tedarikci/disari.ts';
import { emirlerinMusterileri, uretimEmriOzeti, uretimEmriOzetleri } from '../../uretim-emirleri/disari.ts';
import { BELGEDE_FARKLI_SAHIP, binde, KART_BASKA_SAHIPLI, KART_MUSTERI_MALZEMESI_DEGIL, KIMIN_MALZEMESI_SECIN, LOT_SAHIBI_FARKLI, LOT_SAHIBI_GIRISE_UYMAZ, SAHIP_YALNIZ_DIGER, partiOnerisi } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';

export const partininSahibi = async (db: Db, partiId: number | null): Promise<number | null> => partiId === null ? null : (await sorgular.partiSahipleri(db, [partiId])).get(partiId) ?? null;
// Miktar partiden partiye geçerken sahip de geçer. Yalnız hiç hareketi olmayan parti sahibi devralır: içinde bizim malımız duran partiye
// müşterinin malı, müşterinin partisine bizimki karışmaz. Partilerin stok satırları kilitliyken çağrılır. islenmis: işlenmiş parça işine bağlıdır ve sahipleri
// işin harcadığından okunur; aynı işin parçaları bir lotta toplanabilir, sahip yalnız çelişmiyorsa yazılır.
export async function sahibiDevral(db: Db, kisiId: number, kaynakParti: number, hedefParti: number, islenmis = false): Promise<void> {
  if (kaynakParti === hedefParti) return;
  const sahipler = await sorgular.partiSahipleri(db, [kaynakParti, hedefParti]);
  const kaynak = sahipler.get(kaynakParti);
  if (kaynak === sahipler.get(hedefParti)) return;
  if (kaynak === undefined || sahipler.has(hedefParti) || !await sorgular.partiHareketsizMi(db, hedefParti)) {
    if (islenmis) return;
    throw cakisma(LOT_SAHIBI_FARKLI);
  }
  await sorgular.partiSahibiYaz(db, hedefParti, kaynak, kisiId);
}

// Birleştirme penceresi ve komutu aynı engeli söyler. Lotların hammaddesi (hâli olmayan) tek sahibin olmalı.
export async function birlesmeSahipEngeli(db: Db, lotlar: readonly { lotNo: string; hamPartileri: readonly number[] }[]): Promise<string | null> {
  const sahipler = await sorgular.partiSahipleri(db, lotlar.flatMap((l) => l.hamPartileri));
  if (sahipler.size === 0) return null;
  const dolu = lotlar.filter((l) => l.hamPartileri.length > 0);
  const sahibi = (l: { hamPartileri: readonly number[] }): string => l.hamPartileri.map((p) => sahipler.get(p) ?? 0).sort((a, b) => a - b).join();
  const farkli = dolu.find((l) => sahibi(l) !== sahibi(dolu[0]!));
  return farkli === undefined ? null : `${dolu[0]!.lotNo} ve ${farkli.lotNo} birleştirilemez: ${LOT_SAHIBI_FARKLI}`;
}

// Mal kabulün satırlarına yazılacak sahip. Belge başına tek sahip vardır; bütün miktarı müşterinin olan kartta sahibi kart söyler, partiye yazılmaz.
export type SatirSahibi = (malzemeId: number) => number | null;
export async function kabulSahibi(db: Db, g: { tur: string; malzemeIdler: readonly number[]; verilen: number | null | undefined; sorulur: boolean }): Promise<SatirSahibi> {
  const kartlar = await kartSahiplikleri(db, g.malzemeIdler);
  const kod = async (no: number): Promise<string> => (await malzemeOzetleri(db, [no])).get(no)?.kod ?? `#${String(no)}`;
  if (g.tur !== 'diger') {
    if (g.verilen != null) throw dogrulama(SAHIP_YALNIZ_DIGER, 'sahipFirmaId');
    return () => null;
  }
  const bul = (uygun: (k: KartSahipligi) => boolean): number | undefined => [...kartlar].find(([, k]) => uygun(k))?.[0];
  if (g.verilen == null) {
    const secilecek = g.verilen === undefined && g.sorulur ? bul((k) => k.musteriMalzemesi && k.tekSahip === null) : undefined;
    if (secilecek !== undefined) throw dogrulama(KIMIN_MALZEMESI_SECIN(await kod(secilecek)), 'sahipFirmaId');
    return () => null;
  }
  const sahip = g.verilen;
  const firma = await firmaOzeti(db, sahip);
  if (firma === null || !firma.aktif || firma.tur === 'tedarikci') throw dogrulama('Malzemenin sahibi, aktif bir müşteri olmalı.', 'sahipFirmaId');
  const secilmemis = bul((k) => !k.musteriMalzemesi), baska = bul((k) => k.tekSahip !== null && k.tekSahip !== sahip);
  if (secilmemis !== undefined) throw dogrulama(KART_MUSTERI_MALZEMESI_DEGIL(await kod(secilmemis)), 'sahipFirmaId');
  if (baska !== undefined) throw dogrulama(KART_BASKA_SAHIPLI(await kod(baska)), 'sahipFirmaId');
  return (malzemeId) => (kartlar.get(malzemeId)?.tekSahip === null ? sahip : null);
}
// Düzeltilen belgenin sahibi. Bütün miktarı müşterinin olan kartta sahibi kart söyler, sayılmaz. Belgede kalan kartların lotları farklı sahiplerdeyse
// (kartın seçimi sonradan değişmiştir) tek sahip birini yanlış yazar.
export async function duzeltilenSahip(db: Db, satirlar: readonly { malzemeId: number; partiId: number | null }[], kalan: ReadonlySet<number>): Promise<number | undefined> {
  if (kalan.size === 0) return undefined;
  const [kartlar, lotlar] = [await kartSahiplikleri(db, satirlar.map((s) => s.malzemeId)), await sorgular.partiSahipleri(db, satirlar.flatMap((s) => s.partiId ?? []))];
  const lotta = satirlar.filter((s) => (kartlar.get(s.malzemeId)?.tekSahip ?? null) === null), kalanlar = lotta.filter((s) => kalan.has(s.malzemeId));
  const sahipler = new Set((kalanlar.length > 0 ? kalanlar : lotta).map((s) => (s.partiId === null ? null : lotlar.get(s.partiId) ?? null)));
  if (sahipler.size > 1) throw dogrulama(BELGEDE_FARKLI_SAHIP, 'satirlar');
  return [...sahipler][0] ?? undefined;
}
// Yeni açılan parti sahibini alır; var olan partiye yalnız sahibi aynı olan miktar girer.
export async function girenSahibiYaz(db: Db, kisiId: number, g: { partiId: number; malzemeId: number; yeni: boolean; sahip: number | null; alan: string }): Promise<void> {
  if (g.yeni) { if (g.sahip !== null) await sorgular.partiSahibiYaz(db, g.partiId, g.sahip, kisiId); return; }
  const lotun = await partininSahibi(db, g.partiId);
  // Bütün miktarı müşterinin olan kartta girişin sahibini kart söyler; lotta yazılı olan aynı müşteriyse giriş onundur.
  if (lotun === g.sahip || g.sahip === null && lotun === (await kartSahiplikleri(db, [g.malzemeId])).get(g.malzemeId)?.tekSahip) return;
  throw dogrulama(LOT_SAHIBI_GIRISE_UYMAZ((await sorgular.partiBul(db, g.partiId))?.lotNo ?? String(g.partiId)), g.alan);
}

// Lotun sahipleri: yazılı sahibi ya da, bir işin ürünüyse, o işin harcadığı malın sahipleri (lotNo yalnız ürün lotunda doludur). Sahibi olmayan lot
// haritada yoktur. haricEmir: kendi ürünü işi durdurmaz.
export interface LotSahipleri { sahipler: readonly number[]; lotNo?: string }
export async function partilerinSahipleri(db: Db, partiIdler: readonly number[], haricEmir: number | null = null): Promise<Map<number, LotSahipleri>> {
  const kunyeler = await sorgular.lotKunyeleri(db, partiIdler);
  const sonuc = new Map<number, LotSahipleri>(kunyeler.flatMap((p) => (p.sahip === null ? [] : [[p.id, { sahipler: [p.sahip] }] as const])));
  const urunler = kunyeler.flatMap((p) => (p.sahip !== null || p.uretimEmriId === null || p.uretimEmriId === haricEmir ? [] : [{ ...p, uretimEmriId: p.uretimEmriId }]));
  const uretimler = await uretimlerinSahipleri(db, urunler.map((p) => p.uretimEmriId));
  if (uretimler.size === 0) return sonuc;
  // İşin adını taşıyan hammadde lotu ürün değildir; sahibi yazılı değilse bizimdir.
  const ozetler = await uretimEmriOzetleri(db, [...uretimler.keys()]);
  for (const p of urunler) {
    const sahipler = uretimler.get(p.uretimEmriId);
    if (sahipler !== undefined && ozetler.get(p.uretimEmriId)?.malzemeNo === p.malzemeId) sonuc.set(p.id, { sahipler: [...sahipler], lotNo: p.lotNo });
  }
  return sonuc;
}
// İşin harcadığı müşteri malının sahipleri: emir -> firmalar. Kolun hammaddesini üst işi harcamış olabilir. Müşteri malı harcamamış iş haritada yoktur.
export async function uretimlerinSahipleri(db: Db, emirIdler: readonly number[]): Promise<Map<number, Set<number>>> {
  const emirler = [...new Set(emirIdler)], kartlar = await musteriKartlari(db);
  if (emirler.length === 0 || kartlar.size === 0 && !await sorgular.sahipliPartiVarMi(db)) return new Map();
  const zincirler = new Map<number, number[]>();
  for (const emir of emirler) {
    const zincir = [emir];
    for (let ust = (await uretimEmriOzeti(db, emir))?.ustEmirId ?? null; ust !== null; ust = (await uretimEmriOzeti(db, ust))?.ustEmirId ?? null) zincir.push(ust);
    zincirler.set(emir, zincir);
  }
  const hepsi = [...new Set([...zincirler.values()].flat())];
  const karttan = kartlar.size === 0 ? [] : (await sorgular.emirlerinHamTuketimi(db, [...kartlar.keys()], hepsi)).filter((x) => binde(x.miktar) > 0n);
  const harcanan = [...karttan.map((x) => ({ emir: x.uretimEmriId, sahip: kartlar.get(x.malzemeId)! })), ...(await sorgular.emirlerinSahipliTuketimi(db, hepsi)).map((x) => ({ emir: x.uretimEmriId, sahip: x.sahip }))];
  return new Map(emirler.flatMap((emir) => {
    const l = new Set(harcanan.filter((h) => zincirler.get(emir)!.includes(h.emir)).map((h) => h.sahip));
    return l.size === 0 ? [] : [[emir, l] as const];
  }));
}
// Kendiliğinden seçim: başka müşterinin partisi atlanır, işin müşterisinin partisi bizimkinden önce gelir. İşin adına zaten duran satır kalır.
export async function musteriyeGore<T extends { partiId: number | null; kendi?: boolean }>(db: Db, satirlar: readonly T[], musteri: number | null): Promise<(T & { musterinin?: true })[]> {
  const lotlar = await partilerinSahipleri(db, satirlar.flatMap((x) => x.partiId ?? []));
  if (lotlar.size === 0) return [...satirlar];
  const l = satirlar.flatMap((x): (T & { musterinin?: true })[] => {
    const o = partiOnerisi(x.partiId === null ? [] : lotlar.get(x.partiId)?.sahipler ?? [], musteri);
    return o.once === true ? [{ ...x, musterinin: true }] : o.onerilmez === true && x.kendi !== true ? [] : [x];
  });
  const sira = (x: T & { musterinin?: true }): number => (x.kendi === true ? 0 : x.musterinin === true ? 1 : 2);
  return l.sort((a, b) => sira(a) - sira(b));
}
export async function isinMusterisi(db: Db, uretimEmriId: number | null): Promise<number | null> {
  const l = uretimEmriId === null ? [] : (await emirlerinMusterileri(db, [uretimEmriId])).get(uretimEmriId) ?? [];
  return l.length === 1 ? l[0]! : null;
}
// İşin adını taşımayan satırda duran, başka müşterinin malı: iş onu ne görür ne alır.
export async function baskasininLotlari(db: Db, istenen: readonly { partiIdler: readonly number[]; uretimEmriId: number | undefined }[]): Promise<(partiId: number | null, uretimEmriId: number | undefined) => boolean> {
  const partiler = [...new Set(istenen.flatMap((i) => i.partiIdler))];
  const sahipler = partiler.length === 0 ? new Map<number, number>() : await sorgular.partiSahipleri(db, partiler);
  if (sahipler.size === 0) return () => false;
  const musteriler = await emirlerinMusterileri(db, [...new Set(istenen.flatMap((i) => i.uretimEmriId ?? []))]);
  return (partiId, uretimEmriId) => {
    const sahip = partiId === null ? undefined : sahipler.get(partiId), l = uretimEmriId === undefined ? [] : musteriler.get(uretimEmriId) ?? [];
    return sahip !== undefined && partiOnerisi([sahip], l.length === 1 ? l[0]! : null).onerilmez === true;
  };
}
// Depo önerilerinin satır işareti. Müşterinin lotu yoksa işlerin müşterisi okunmaz.
export interface OneriLotu { sahipFirmaId: number | null; partiId?: number | null; uretimEmriId?: number | null }
export type OneriIsareti = (satir: OneriLotu, uretimEmriId: number | null) => ReturnType<typeof partiOnerisi>;
export async function oneriIsaretleri(db: Db, satirlar: readonly OneriLotu[], emirler: readonly (number | null)[]): Promise<OneriIsareti> {
  const urunLotlari = satirlar.flatMap((x) => (x.sahipFirmaId === null && x.uretimEmriId != null && x.partiId != null ? [x.partiId] : []));
  const urunler = urunLotlari.length === 0 ? new Map<number, LotSahipleri>() : await partilerinSahipleri(db, urunLotlari);
  if (urunler.size === 0 && satirlar.every((x) => x.sahipFirmaId === null)) return () => ({});
  const musteriler = await emirlerinMusterileri(db, [...new Set(emirler.flatMap((e) => e ?? []))]);
  const musterisi = (e: number | null): number | null => { const l = e === null ? [] : musteriler.get(e) ?? []; return l.length === 1 ? l[0]! : null; };
  return (x, e) => partiOnerisi(x.sahipFirmaId !== null ? [x.sahipFirmaId] : x.partiId == null ? [] : urunler.get(x.partiId)?.sahipler ?? [], musterisi(e));
}
