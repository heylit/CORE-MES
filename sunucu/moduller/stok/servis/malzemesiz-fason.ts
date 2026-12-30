// Malzemesi hiç yazılmamış işin fasonu: operasyonların sayımı stoğa yazılmaz, parça fasondan dönene kadar stokta yoktur (5464, 5480).
import type { Db } from '#cekirdek/db.ts';
import { dogrulama } from '#cekirdek/hata.ts';
import { emirlerinBirlesmisKollari, fasonFirmadaki, fasonHareketiOzeti, isEmriOzeti, uretimEmriOzeti } from '../../uretim-emirleri/disari.ts';
import { binde, bindenMetin, urunuZatenGirilmis } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { type AdimBilgisi, adimBilgisi } from './adim-plani.ts';
import { type FasonAdimi, firmadakiYariSatirlari, kendiEmirleri } from './fason-payi.ts';
import { emirAilesi } from './kol-emri.ts';
import { akistan, bakiyeDegistir, hareket, uretimPartisi } from './ortak.ts';

const enAz = (a: bigint, b: bigint): bigint => (a < b ? a : b);
const enCok = (a: bigint, b: bigint): bigint => (a > b ? a : b);

const aileninEmirleri = async (db: Db, emir: number): Promise<number[]> => [...new Set([emir, ...(await emirAilesi(db, [emir])).uyeler])].sort((a, b) => a - b);

// Rotasında malzeme yazılı olmayan düz iş.
export const malzemesizIs = (b: AdimBilgisi): boolean => b.tasinan === null && b.onculOpNolari === null;
// Dönüş, ürünü ailenin kilidiyle açar. Elle üretim girişi ve tamamlama o kilidi emirden önce alır; dönüş emri önce tutarsa ikisi birbirini bekler.
export async function malzemesizIsleriKilitle(db: Db, isEmriIdleri: readonly number[]): Promise<void> {
  const emirler = new Set<number>();
  for (const id of new Set(isEmriIdleri)) {
    const b = await adimBilgisi(db, id);
    if (b !== null && malzemesizIs(b)) for (const e of await aileninEmirleri(db, b.uretimEmriId)) emirler.add(e);
  }
  for (const e of [...emirler].sort((a, b) => a - b)) await sorgular.emirTamamlamaKilidi(db, e);
}

// Gidişin işletmeden alabileceği ürün. Dönen parça gidecek olanla aynı hâldedir, ayırt edilmezse aynı operasyona yeniden gider: bu operasyondan
// dönüp işletmede duran ürün eldekinden düşülür. Bir kısmı hurdaya çıkmışsa eldeki az görünür; bu operasyona varmış ama gitmemiş ürün hareketlerden de
// okunur. Emrin adedinden fazla yazılan gidiş dönmüş parçanın yeniden gönderilmesidir. Bölünen işin ürünü üstünün adınadır, bütün aile okunur.
// hak: gidenin önceki operasyonda sayılmış kısmı; önceki operasyon istasyonsuzsa (fason) fazlası oradan dönmemiştir, işletmedeki dönmüş ürün onun yerine gitmez.
// gidecek: kaydı henüz yazılmamış gidişin adedi; verilmezse gidiş yazılmıştır, sayaç onu taşır.
// girilen: işe üretim girişi yazılıyor; sayılmadan giden parçanın girişi sonradan yazılınca istasyonun eksisini kapatır.
export async function gidebilecekUrun(
  db: Db, d: FasonAdimi & { malzemeId: number; istasyonlu: boolean }, m: { istenen: bigint; hak: bigint; gidecek?: number },
): Promise<{ miktar: bigint; girilen: boolean }> {
  const opNo = (await isEmriOzeti(db, d.isEmriId))?.opNo;
  const emirler = await aileninEmirleri(db, d.uretimEmriId);
  const yol = await sorgular.urununFasonYolu(db, d.malzemeId, emirler);
  const girilen = yol.some((y) => y.yon === 'giris');
  if (opNo === undefined || !yol.some((y) => y.yon === 'donus' && y.op === opNo)) return { miktar: m.istenen, girilen };
  let duran = 0n, gitmemis = 0n;
  for (const y of yol) {
    const gidis = y.gidisId === null ? null : await fasonHareketiOzeti(db, y.gidisId);
    const op = gidis === null ? y.op : (await isEmriOzeti(db, gidis.isEmriId))?.opNo ?? null;
    const miktar = y.yon === 'gidis' ? -binde(y.miktar) : binde(y.miktar);
    if (op !== null && (op > opNo || (op === opNo && y.yon === 'donus'))) duran += miktar;
    else gitmemis += miktar;
  }
  const yeniden = (await fasonFirmadaki(db, d.isEmriId)).giden + (m.gidecek ?? 0) - ((await uretimEmriOzeti(db, d.uretimEmriId))?.adet ?? 0);
  const gitmeyen = enCok(enCok(binde(await sorgular.isletmedekiUrun(db, d.malzemeId, emirler)) - enCok(duran, 0n), gitmemis), 0n);
  return { miktar: (d.istasyonlu ? gitmeyen : enAz(gitmeyen, m.hak)) + (yeniden > 0 ? BigInt(yeniden) * 1000n : 0n), girilen };
}

// Dönen adedin firmada bulunmayanı kadar emrin ürünü firmada açılır, dönüş onu getirir. İşe giren ürün emrin adedini (fazlası gönderildiyse
// gideni) aşmaz: aşacaksa parça elle girilmiş ya da önceki fasondan dönmüştür, ikinci kez açılmaz, yeri söylenir. Bölünen işin parçası üstünde de sayılır: ayrılan hatalı parçanın ürünü ana işte girilmiştir. Üretim girişi de aynı
// kilitle sayar.
export async function malzemesizParcayiAc(
  db: Db, kisiId: number, d: FasonAdimi & { malzemeId: number; konumlar: readonly number[]; yolda: () => Promise<number>; ilkSatir: boolean; emirNo: string; opNo: number; istenen: bigint; alan: string },
): Promise<void> {
  const uyeler = await aileninEmirleri(db, d.uretimEmriId);
  for (const e of uyeler) await sorgular.emirTamamlamaKilidi(db, e);
  const f = await fasonFirmadaki(db, d.isEmriId);
  const firmada = (await firmadakiYariSatirlari(db, d.konumlar, { malzemeId: d.malzemeId, statuId: null, emirPartisi: true, aileLotu: true }, d)).reduce((t, b) => t + binde(b.pay), 0n);
  const eksik = enAz(d.istenen, BigInt(f.adet) * 1000n) - firmada;
  if (eksik <= 0n) return;
  const adetler = new Map<number, number>();
  for (const e of uyeler) adetler.set(e, (await uretimEmriOzeti(db, e))?.adet ?? 0);
  const katilan = new Set([...(await emirlerinBirlesmisKollari(db, uyeler)).values()].flat());
  const asan = async (emirler: readonly number[], adet: number) => {
    const giren = binde(await sorgular.emirlerinUrunGirisi(db, emirler, d.malzemeId));
    return { emirler, giren, fazla: giren + eksik - BigInt(adet) * 1000n };
  };
  const kendi = await asan(await kendiEmirleri(db, d), Math.max(adetler.get(d.uretimEmriId)!, f.giden));
  const aile = await asan(uyeler, Math.max(uyeler.reduce((t, e) => t + (katilan.has(e) ? 0 : adetler.get(e)!), 0), f.giden));
  const { emirler, giren, fazla } = aile.fazla > kendi.fazla ? aile : kendi;
  const konumId = await d.yolda();
  if (fazla > 0n && firmada <= 0n && d.ilkSatir) {
    const yerler = await sorgular.urununYerleri(db, d.malzemeId, emirler, [...d.konumlar, konumId]);
    throw dogrulama(urunuZatenGirilmis({ giren, eksik, fazla, yerler, hedef: (await sorgular.konumKodlari(db, [konumId]))[0]?.kod ?? '' }), d.alan);
  }
  // Firmada parça bulunduysa (ya da belgenin önceki satırı aldıysa) açılamayan adet kişiye sorulur (fasonFazlalariniSonuclandir).
  const miktar = fazla > 0n ? eksik - fazla : eksik;
  if (miktar <= 0n) return;
  const partiId = await uretimPartisi(db, { malzemeId: d.malzemeId, uretimEmriId: d.uretimEmriId, refakatPartisiId: null, kisiId });
  await akistan(db, 'fason', () => sorgular.hareketYaz(db, hareket({
    tur: 'giris', malzemeId: d.malzemeId, miktar: bindenMetin(miktar), kisiId, partiId, partiSecimi: 'giris', hedefKonumId: konumId, hedefKaliteDurumu: 'serbest', girisKaynagi: 'uretim',
    uretimEmriId: d.uretimEmriId, isEmriId: d.isEmriId, aciklama: `Malzemesi yazılmamış fason işinin parçası · emir ${d.emirNo} · OP ${String(d.opNo)}`,
  })));
  await bakiyeDegistir(db, { malzemeId: d.malzemeId, konumId, partiId, statuId: null, kaliteDurumu: 'serbest', fark: miktar, ilkGiris: new Date().toISOString() });
}
