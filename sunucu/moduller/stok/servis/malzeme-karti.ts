import type { Db } from '#cekirdek/db.ts';
import type { MalzemeTuru } from '#paylasilan/sozlesme/stok.ts';
import { istasyonAdlari } from '../../istasyonlar/disari.ts';
import { kisiAdlari } from '../../kisiler/disari.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import { binde, bindenMetin, ilkAcikAdim, teslimAdimiBul, teslimEtiketAdimlari, type TeslimRotaAdimi } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import type { RefakatPartisiHam } from '../sorgular.ts';
import { lotuEmriyle } from './kol-emri.ts';
import { emirNoHaritasi } from './ortak.ts';
import { depoMu, teslimEtiketleri, type TeslimEtiketi } from './teslim-etiketi.ts';
import { teslimRotasi } from './teslim-rotasi.ts';
import { statuler } from './uretim.ts';

// ---- 4706: üretim lotunun malzeme kartı ------------------------------------------------------------------------------------------
// Kart basıldığı andaki yeri söyler: yoldaki lotta teslimin uçları, duran lotta stoğun durduğu yer ve rotadaki sıradaki adım. Bilinmeyen
// uç boş kalır (uydurulmaz).
export interface MalzemeKarti extends Omit<TeslimEtiketi, 'durum' | 'miktar' | 'uretimLotu'> { lotNo: string; miktar: string | null; malzemeTuru: MalzemeTuru | null }
type Uc = TeslimEtiketi['hedef'];
type Kart = Pick<MalzemeKarti, 'miktar' | 'statuAd' | 'kaynak' | 'hedef' | 'gonderenAd' | 'gonderim'> & { malzemeId: number };

// Olmayan, iptal ya da başka lota birleşmiş lot sonuçta yoktur: kâğıdı basılmaz, okutulunca birleştiği lot açılır.
export async function malzemeKartlari(db: Db, idler: readonly number[]): Promise<MalzemeKarti[]> {
  const lotlar: RefakatPartisiHam[] = [];
  for (const id of new Set(idler)) {
    const l = await sorgular.refakatPartisiBul(db, id);
    if (l !== null && l.uretimLotNo !== null && l.durum === 'acik' && l.birlestigiRefakatPartisiId === null) lotlar.push(await lotuEmriyle(db, l));
  }
  if (lotlar.length === 0) return [];
  const nolar = await emirNoHaritasi(db, lotlar.map((l) => l.uretimEmriId));
  const kartlar: { l: RefakatPartisiHam; kart: Kart }[] = [];
  for (const l of lotlar) {
    const yoldaki = await sorgular.uretimLotuYoldakiTeslimi(db, l.id);
    kartlar.push({ l, kart: yoldaki === null ? await duranLot(db, l) : await yoldakiLot(db, yoldaki.id) });
  }
  const malzemeler = await malzemeOzetleri(db, [...new Set(kartlar.map((k) => k.kart.malzemeId))]);
  const sonuc: MalzemeKarti[] = [];
  for (const { l, kart: { malzemeId, ...kart } } of kartlar) {
    const m = malzemeler.get(malzemeId);
    sonuc.push({
      ...kart, id: l.id, no: l.uretimLotNo!, lotNo: l.uretimLotNo!, malzemeKod: m?.kod ?? null, malzemeAd: m?.ad ?? null, birim: m?.birim ?? null,
      malzemeTuru: m?.tur ?? null, uretimEmriId: l.uretimEmriId, emirNo: nolar.get(l.uretimEmriId) ?? null,
    });
  }
  return sonuc;
}
// 4871: malzemeKartlari'nın vermediği lotların numarası ve nedeni; olmayan ya da lot numarasız kimlik sonuçta yoktur.
export async function malzemeKartiEngelleri(db: Db, idler: readonly number[]): Promise<Map<number, { no: string; neden: string }>> {
  const sonuc = new Map<number, { no: string; neden: string }>();
  for (const id of new Set(idler)) {
    const l = await sorgular.refakatPartisiBul(db, id);
    if (l === null || l.uretimLotNo === null) continue;
    if (l.birlestigiRefakatPartisiId !== null) sonuc.set(id, { no: l.uretimLotNo, neden: 'başka lota birleşti' });
    else if (l.durum !== 'acik') sonuc.set(id, { no: l.uretimLotNo, neden: 'iptal edildi' });
  }
  return sonuc;
}
async function yoldakiLot(db: Db, teslimId: number): Promise<Kart> {
  const [e] = await teslimEtiketleri(db, [teslimId]);
  const t = (await sorgular.teslimBul(db, teslimId))!;
  // Etiketli pay teslim etiketinden düşer; kart lotun bütün adedini yazar.
  return { malzemeId: t.malzemeId, miktar: t.miktar, statuAd: e!.statuAd, kaynak: e!.kaynak, hedef: e!.hedef, gonderenAd: e!.gonderenAd, gonderim: e!.gonderim };
}
// Lotta hammadde kaldıkça kart onu yazar; hammadde bitince lotun çıkan parçasıdır. Adet yalnız o malzemenin aynı yer ve aynı adımdaki
// payıdır: iki adımın parçası tek sayıda toplanmaz.
async function duranLot(db: Db, l: RefakatPartisiHam): Promise<Kart> {
  const hepsi = await sorgular.uretimLotlariStogu(db, [l.id]);
  const ilk = hepsi.find((s) => s.malzemeId === l.malzemeId) ?? hepsi[0];
  const stok = ilk === undefined ? [] : hepsi.filter((s) => s.malzemeId === ilk.malzemeId && s.konumId === ilk.konumId && s.statuId === ilk.statuId);
  const malzemeId = ilk?.malzemeId ?? l.malzemeId;
  const miktar = ilk === undefined ? null : bindenMetin(stok.reduce((a, s) => a + binde(s.miktar), 0n));
  const son = await sorgular.lotunGelisi(db, l.id);
  const [gelis] = son.teslimId === null ? [] : await teslimEtiketleri(db, [son.teslimId]);
  const kisi = gelis === undefined ? { gonderenAd: (await kisiAdlari(db, [son.kisiId])).get(son.kisiId) ?? null, gonderim: l.kayitZamani }
    : { gonderenAd: gelis.gonderenAd, gonderim: gelis.gonderim };
  const adimlar = await teslimRotasi(db, l.uretimEmriId, ilk !== undefined && ilk.statuId !== null);
  const uc = ilk === undefined ? undefined : (await sorgular.teslimUclari(db, [ilk.konumId]))[0];
  const istasyonAd = await istasyonAdlari(db, [...new Set(adimlar.flatMap((a) => (a.istasyonId === null ? [] : [a.istasyonId])))]);
  const adimUcu = (a: TeslimRotaAdimi | null): Uc => ({ ad: a === null ? '' : (a.istasyonId === null ? undefined : istasyonAd.get(a.istasyonId)) ?? a.ad, opNo: a?.opNo ?? null, depo: false, sevk: false });
  if (ilk !== undefined && ilk.statuId !== null) {
    const statuAd = (await statuler(db)).statuler.find((s) => s.id === ilk.statuId)?.ad ?? null;
    const op = teslimEtiketAdimlari(adimlar, null, null, ilk.statuId);
    return { ...kisi, malzemeId, miktar, statuAd, kaynak: adimUcu(op.kaynak), hedef: adimUcu(op.hedef) };
  }
  const istasyonId = uc?.istasyonId ?? null;
  const istek = istasyonId !== null ? istasyonId
    : (await sorgular.emrinAcikIstekleri(db, l.uretimEmriId, false)).find((i) => i.malzemeId === l.malzemeId && i.istasyonId !== null)?.istasyonId ?? null;
  const hedef = teslimAdimiBul(adimlar, null, istek) ?? (istasyonId === null ? ilkAcikAdim(adimlar) : null);
  const kaynak = istasyonId !== null && gelis !== undefined ? gelis.kaynak
    : { ad: istasyonId === null ? uc?.ad ?? uc?.kod ?? '' : '', opNo: null, depo: istasyonId === null && depoMu(uc) };
  return { ...kisi, malzemeId, miktar, statuAd: null, kaynak, hedef: adimUcu(hedef) };
}

// Kartın kâğıdı basıldı mı: baskı defteri Etiket Merkezi'nindir, kablolamayla okunur. Bağsız süreçte basılı sayılmaz.
export type MalzemeKartiBasimCozucusu = (db: Db, lotIdler: readonly number[]) => Promise<ReadonlySet<number>>;
let basilmisKartlar: MalzemeKartiBasimCozucusu = async () => new Set();
export function malzemeKartiBasimCozucusuKaydet(c: MalzemeKartiBasimCozucusu): void { basilmisKartlar = c; }

// Lotun kartıyla giden teslimler (bir lot, bir hareket, bir kâğıt): işlenmemiş malzemenin ilk çıkışı. İşlenmiş parçada ve sonraki
// taşımada SONRAKİ değişmiştir; onların kâğıdı teslim etiketidir.
export async function kartlaGidenTeslimler(db: Db, teslimIdler: readonly number[]): Promise<Map<number, { id: number; lotNo: string; basili: boolean }>> {
  const satirlar = await sorgular.kartlaGidenler(db, teslimIdler);
  if (satirlar.length === 0) return new Map();
  const basili = await basilmisKartlar(db, [...new Set(satirlar.map((s) => s.lotId))]);
  return new Map(satirlar.map((s) => [s.teslimId, { id: s.lotId, lotNo: s.lotNo, basili: basili.has(s.lotId) }]));
}
