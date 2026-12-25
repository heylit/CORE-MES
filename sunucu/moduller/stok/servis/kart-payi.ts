import type { Db } from '#cekirdek/db.ts';
import { dogrulama } from '#cekirdek/hata.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { bolunmeAgaclari, emirMalzemeleri, emirlerinBirlesmisKollari, emirlerinMalzemeIhtiyaci, uretimEmriOzetleri } from '../../uretim-emirleri/disari.ts';
import { binde, bindenMetin, emreVerilen, ihtiyacToplami, kartKalani, kartPayi, kartPayiEngeli, kartPayliSatir, refakatEtiketi, type KartKalani } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import type { RefakatPartisiHam } from '../sorgular.ts';
import { satirlariPaylaraBol } from './kol-emri.ts';
import { emirNoDe, emirNoHaritasi } from './ortak.ts';
import { sartliPaylari } from './sartli-pay.ts';
import { ihtiyacaVerilen } from './verilen.ts';

// 4703: numarasız (eski akış) refakat kartının lotundaki payı ve depodan verilecek kalanı. Üretim lotunun kartı kendi partisini taşır; buraya
// girmez.
export const numarasizLotluKart = (r: RefakatPartisiHam): r is RefakatPartisiHam & { partiId: number } => r.uretimLotNo === null && r.partiId !== null;

// Kartın ailesi: kartın, üst kartlarının ve ona birleşen kartların emirleri, bunların üste katılmış kollarıyla.
async function kartAilesi(db: Db, r: RefakatPartisiHam): Promise<Set<number>> {
  const soy = await sorgular.refakatPartileriBul(db, await sorgular.refakatSoyu(db, r.id));
  const emirler = new Set([r.uretimEmriId, ...soy.map((x) => x.uretimEmriId)]);
  for (const id of [...(await emirlerinBirlesmisKollari(db, [...emirler])).values()].flat()) emirler.add(id);
  return emirler;
}
// Bu lotta kendi açık kartı olmayan kolun malzemesi üst kartla görünür; kartı olan kol ayrıdır.
async function kartsizKollariKat(db: Db, partiId: number, emirler: Set<number>, adaylar: readonly number[]): Promise<void> {
  const disarida = adaylar.filter((id) => !emirler.has(id));
  if (disarida.length === 0) return;
  const ustler = await emirMalzemeleri(db, disarida);
  const kartli = new Set((await sorgular.emirlerinRefakatPartileri(db, disarida))
    .filter((x) => x.durum === 'acik' && x.partiId === partiId && x.uretimLotNo === null && x.birlestigiRefakatPartisiId === null).map((x) => x.uretimEmriId));
  for (let eklendi = true; eklendi;) {
    eklendi = false;
    for (const id of disarida) {
      const ust = ustler.get(id)?.ustEmirId ?? null;
      if (!emirler.has(id) && !kartli.has(id) && ust !== null && emirler.has(ust)) { emirler.add(id); eklendi = true; }
    }
  }
}

export interface KartSatirAnahtari { konumId: number; konumTur: string; statuId: number | null; kaliteDurumu: KaliteDurumu }
// Kartın lotunun bir satırında görünen payı ve kendi emrinin oradan yola çıkardığı; pay aranmayan (depo) satırda null.
export type KartPayiOku = (satir: KartSatirAnahtari, serbest: bigint) => { pay: bigint; yolda: bigint } | null;
export async function kartPaylari(db: Db, r: RefakatPartisiHam & { partiId: number }): Promise<KartPayiOku> {
  const hepsi = await sorgular.partininEmirNetleri(db, r.malzemeId, r.partiId);
  // Statülü şartlı satırda net, istasyon ekranının payıdır (4835).
  const sartliMi = (n: { kaliteDurumu: KaliteDurumu; statuId: number | null }): boolean => n.kaliteDurumu === 'sartli' && n.statuId !== null;
  const sartli = await sartliPaylari(db, hepsi.some(sartliMi) ? [r.malzemeId] : []);
  const netler = hepsi.map((n) => {
    const paylar = sartliMi(n) ? sartli.satirda({ ...n, malzemeId: r.malzemeId, partiId: r.partiId }) : null;
    return paylar === null ? n : { ...n, net: bindenMetin(paylar.find((x) => x.uretimEmriId === n.uretimEmriId)?.pay ?? 0n) };
  });
  const satirNo = (s: Omit<KartSatirAnahtari, 'konumTur'>): string => [s.konumId, s.statuId, s.kaliteDurumu].join(':');
  const satirlar = new Map<string, typeof netler>();
  for (const n of netler) satirlar.set(satirNo(n), [...satirlar.get(satirNo(n)) ?? [], n]);
  const bolunen = await satirlariPaylaraBol(db, [...satirlar.values()]);
  const paylar = new Map([...satirlar.keys()].map((a, i) => [a, bolunen[i]!]));
  const emirler = await kartAilesi(db, r);
  await kartsizKollariKat(db, r.partiId, emirler, [...new Set(netler.map((n) => n.uretimEmriId))]);
  return (satir, serbest) => {
    if (!kartPayliSatir(satir.konumTur, satir.statuId)) return null;
    const a = satirNo(satir);
    return {
      pay: kartPayi(serbest, [...paylar.get(a) ?? []].map(([e, net]) => ({ kendi: emirler.has(e), net }))),
      yolda: (satirlar.get(a) ?? []).filter((n) => emirler.has(n.uretimEmriId)).reduce((t, n) => t + binde(n.yolda), 0n),
    };
  };
}
// Kartla gönderilen miktar kartın payını aşarsa kayıt yanlış emre yazılır ve iki emrin sarfını birlikte bozar. Çağıran bakiye satırını
// kilitlemiş olmalı: serbest ve netler yazmadan hemen önce okunur.
export async function kartPayiniDenetle(db: Db, r: RefakatPartisiHam & { partiId: number }, satir: Omit<KartSatirAnahtari, 'konumTur'>, miktar: bigint): Promise<void> {
  const b = (await sorgular.lotBakiyeleri(db, r.partiId)).find((x) => x.konumId === satir.konumId && x.malzemeId === r.malzemeId && x.statuId === satir.statuId && x.kaliteDurumu === satir.kaliteDurumu);
  if (b === undefined || !kartPayliSatir(b.konumTur, b.statuId)) return;
  const serbest = binde(b.miktar) - binde(await sorgular.yoldaAyrilan(db, r.malzemeId, satir.konumId, r.partiId, satir.statuId, satir.kaliteDurumu));
  const pay = (await kartPaylari(db, r))({ ...satir, konumTur: b.konumTur }, serbest)?.pay ?? serbest;
  if (miktar <= pay) return;
  throw dogrulama(kartPayiEngeli(refakatEtiketi(emirNoDe(await emirNoHaritasi(db, [r.uretimEmriId]), r.uretimEmriId), r.uretimEmriId, r.sira), pay), 'miktar');
}

// Kartların depodan verilecek kalanı. İhtiyacı bilinmeyen (reçetesiz emir, ikame malzeme) kart haritada yoktur: kalan uydurulmaz.
export async function kartKalanlari(db: Db, kartlar: readonly RefakatPartisiHam[]): Promise<Map<number, KartKalani>> {
  const lotlu = kartlar.filter(numarasizLotluKart);
  const sonuc = new Map<number, KartKalani>();
  if (lotlu.length === 0) return sonuc;
  const agaclar = await bolunmeAgaclari(db, [...new Set(lotlu.map((r) => r.uretimEmriId))]);
  const emirler = [...new Set([...agaclar.values()].flat().map((e) => e.id))];
  const ihtiyaclar = await emirlerinMalzemeIhtiyaci(db, emirler);
  const adetler = await uretimEmriOzetleri(db, emirler);
  // 5028: istasyondan çekilen de verilendir; ağaçta paylaştırılmış gelir.
  const cekilenler = await ihtiyacaVerilen(db, emirler);
  // Verilen emir ve lot başınadır: aynı emrin aynı lottaki kapanmış ve açık kartı aynı toplamı taşır, bir kez sayılır.
  const verilenler = new Map((await sorgular.emirlerinRefakatPartileri(db, emirler)).map((k) => [`${k.uretimEmriId}:${k.partiId}`, k]));
  const topla = (l: readonly bigint[]): bigint => l.reduce((t, x) => t + x, 0n);
  for (const r of lotlu) {
    const ihtiyac = (emirId: number): bigint =>
      ihtiyacToplami((ihtiyaclar.get(emirId) ?? []).map((m) => ({ malzemeId: m.malzemeNo, brut: m.brut }))).get(r.malzemeId) ?? 0n;
    const cekilen = (emirIdler: readonly number[]): bigint => topla(cekilenler.filter((x) => emirIdler.includes(x.emirId) && x.malzemeId === r.malzemeId).map((x) => binde(x.miktar)));
    // Kol üst karta verilenden sarf edebilir: ağaçta teslim ve çekilen ayrı ayrı toplanır, büyüğü alınır.
    const verilen = (emirIdler: readonly number[]): bigint => emreVerilen(
      topla([...verilenler.values()].filter((k) => emirIdler.includes(k.uretimEmriId) && k.malzemeId === r.malzemeId).map((k) => binde(k.verilen))),
      cekilen(emirIdler));
    if (ihtiyac(r.uretimEmriId) <= 0n) continue;
    const agac = agaclar.get(r.uretimEmriId)!;
    sonuc.set(r.id, kartKalani({
      adet: r.adet, emirAdet: adetler.get(r.uretimEmriId)?.adet ?? 0, karta: binde(verilenler.get(`${r.uretimEmriId}:${r.partiId}`)?.verilen ?? r.verilen),
      emir: { ihtiyac: ihtiyac(r.uretimEmriId), verilen: verilen([r.uretimEmriId]) },
      // Dağıtılmış ana işin kullandığı, partilerin ihtiyacını karşılamaz.
      agac: { ihtiyac: topla(agac.map((e) => (e.uretir ? ihtiyac(e.id) : cekilen([e.id])))), verilen: verilen(agac.map((e) => e.id)) },
    }));
  }
  return sonuc;
}
