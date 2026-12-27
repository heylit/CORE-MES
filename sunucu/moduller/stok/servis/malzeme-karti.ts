import type { Db } from '#cekirdek/db.ts';
import type { MalzemeTuru } from '#paylasilan/sozlesme/stok.ts';
import { istasyonAdlari } from '../../istasyonlar/disari.ts';
import { kisiAdlari } from '../../kisiler/disari.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import { hataliGirdileri, isEmriPlanBilgileri } from '../../uretim-emirleri/disari.ts';
import { binde, bindenMetin, ilkAcikAdim, parcaninCiktigiAdim, teslimAdimiBul, teslimEtiketAdimlari, type TeslimRotaAdimi } from '../kurallar.ts';
import { etiketKarsiliyor, geridenAra, girdiKalemleri, hataliPayiLottaMi, hataliPayiniDus, KART_HATALI_LOT, KART_PARCA_KALMADI, KART_STOK_YOK, kartLotEngeli, kartSatiri, type HataliPayi, type LotSatiri } from '../malzeme-karti-kurallar.ts';
import * as sorgular from '../sorgular.ts';
import type { RefakatPartisiHam } from '../sorgular.ts';
import * as etiketSorgulari from '../sorgular/etiket/sorgular.ts';
import { topluOkumaKapsaminda } from './adim-okumasi.ts';
import { adimGelenYollari, adimGirdiPayi, adimlariHazirla } from './adim-plani.ts';
import { lotlariEmriyle, lotuEmriyle } from './kol-emri.ts';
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

// Olmayan, iptal ya da başka lota birleşmiş lot sonuçta yoktur: kâğıdı basılmaz, okutulunca birleştiği lot açılır. 5346: hatalı parçanın lotu
// ve kullanılabilir parçası olmayan lot da yoktur; adedi boş kart hiçbir yoldan çıkmaz.
export async function malzemeKartlari(db: Db, idler: readonly number[]): Promise<MalzemeKarti[]> {
  const lotlar: RefakatPartisiHam[] = [];
  for (const id of new Set(idler)) {
    const l = await sorgular.refakatPartisiBul(db, id);
    if (l !== null && acikLotMu(l)) lotlar.push(await lotuEmriyle(db, l));
  }
  const haller = await kartHalleri(db, lotlar);
  const nolar = await emirNoHaritasi(db, lotlar.map((l) => l.uretimEmriId));
  const kartlar: { l: RefakatPartisiHam; kart: Kart }[] = [];
  for (const l of lotlar) {
    const h = haller.get(l.id)!;
    if ('engel' in h) continue;
    kartlar.push({ l, kart: 'teslimId' in h ? await yoldakiLot(db, h.teslimId) : await duranLot(db, l, h.satirlar) });
  }
  if (kartlar.length === 0) return [];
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
const acikLotMu = (l: RefakatPartisiHam): boolean => l.uretimLotNo !== null && l.durum === 'acik' && l.birlestigiRefakatPartisiId === null;

// 5346: lotun kartında ne yazacağı ya da neden basılmadığı. satirlar: hatalı parçanın payı düşülmüş, kullanılabilir stok.
type KartSatiri = LotSatiri & { konumKod: string };
type KartHali = { engel: string } | { teslimId: number } | { satirlar: KartSatiri[] };
async function kartHalleri(db: Db, lotlar: readonly RefakatPartisiHam[]): Promise<Map<number, KartHali>> {
  const sonuc = new Map<number, KartHali>();
  for (const l of lotlar) { const engel = kartLotEngeli(l); if (engel !== null) sonuc.set(l.id, { engel }); }
  for (const [lotId, teslimId] of await etiketSorgulari.kartlarinYoldakileri(db, lotlar.flatMap((l) => (sonuc.has(l.id) ? [] : [l.id])))) sonuc.set(lotId, { teslimId });
  const duranlar = lotlar.flatMap((l) => (sonuc.has(l.id) ? [] : [l.id]));
  const stok = await sorgular.uretimLotlariStogu(db, duranlar);
  const stoklu = new Set(stok.map((s) => s.lotId));
  const paylar = await hataliPaylari(db, [...stoklu]);
  const hatalisiDuran = await etiketSorgulari.hatalisiPayiylaDuranLotlar(db, duranlar.filter((id) => !stoklu.has(id)));
  for (const id of duranlar) {
    const hepsi = stok.filter((s) => s.lotId === id).map((s) => ({ malzemeId: s.malzemeId, statuId: s.statuId, konumId: s.konumId, konumKod: s.konumKod, miktar: binde(s.miktar) }));
    if (hepsi.length === 0) { sonuc.set(id, { engel: hatalisiDuran.has(id) ? KART_PARCA_KALMADI : KART_STOK_YOK }); continue; }
    const satirlar = hataliPayiniDus(hepsi, paylar.get(id) ?? []);
    sonuc.set(id, satirlar.length === 0 ? { engel: KART_PARCA_KALMADI } : { satirlar });
  }
  return sonuc;
}
// Lotların stoğunda duran hatalı parça payları. Pay, kaydın kendi emrinde ve adımında sayımın düşeceği girdidir; kalite kararı ve rework
// payı da onu kullanır (adimGirdiPayi); o hâlde yoksa parçanın geldiği yolda geriye aranır (5348). Sorgu sayısı lot sayısıyla büyümesin diye kayıtlar ve adımları baştan okunur.
async function hataliPaylari(db: Db, lotIdler: readonly number[]): Promise<Map<number, HataliPayi[]>> {
  const sonuc = new Map<number, HataliPayi[]>();
  const baglar = await etiketSorgulari.lotlarinHatalilari(db, lotIdler);
  const kayitlar = new Map((await hataliGirdileri(db, [...new Set(baglar.map((b) => b.hataliKaydiId))])).filter((k) => hataliPayiLottaMi(k.karar)).map((k) => [k.id, k]));
  if (kayitlar.size === 0) return sonuc;
  const planlar = await isEmriPlanBilgileri(db, [...new Set([...kayitlar.values()].map((k) => k.isEmriId))]);
  const konumlar = new Map((await sorgular.istasyonKonumlari(db, [...new Set([...planlar.values()].flatMap((p) => (p.istasyonId === null ? [] : [p.istasyonId])))])).map((k) => [k.istasyonId, k.konumId]));
  return topluOkumaKapsaminda(db, async () => {
    await adimlariHazirla(db, [...new Set([...kayitlar.values()].flatMap((k) => k.girdiler.map((g) => g.isEmriId)))]);
    for (const b of baglar) {
      const k = kayitlar.get(b.hataliKaydiId);
      if (k === undefined) continue;
      const konumId = konumlar.get(planlar.get(k.isEmriId)?.istasyonId ?? 0) ?? null;
      for (const g of k.girdiler) {
        const pay = geridenAra(girdiKalemleri(await adimGirdiPayi(db, k.uretimEmriId, g.isEmriId, g.adet) ?? []), await adimGelenYollari(db, k.uretimEmriId, g.isEmriId, g.adet));
        sonuc.set(b.lotId, [...sonuc.get(b.lotId) ?? [], ...pay.map((p) => ({ ...p, konumId, adet: g.adet }))]);
      }
    }
    return sonuc;
  });
}

// 4871: malzemeKartlari'nın vermediği lotların numarası ve nedeni; olmayan ya da lot numarasız kimlik sonuçta yoktur. hataliKaydiId: hatalı
// parçanın lotunda basılacak etiketin kaydı (kaydına bağlı olmayan eski lotta null).
export interface MalzemeKartiEngeli { no: string; neden: string; hataliKaydiId: number | null }
export async function malzemeKartiEngelleri(db: Db, idler: readonly number[]): Promise<Map<number, MalzemeKartiEngeli>> {
  const sonuc = new Map<number, MalzemeKartiEngeli>();
  const lotlar = (await sorgular.refakatPartileriBul(db, [...new Set(idler)])).filter((l) => l.uretimLotNo !== null);
  const haller = await kartHalleri(db, lotlar.filter(acikLotMu));
  const hatalilar = await etiketSorgulari.lotlarinHataliKayitlari(db, lotlar.map((l) => l.id));
  for (const l of lotlar) {
    const h = haller.get(l.id);
    const neden = l.birlestigiRefakatPartisiId !== null ? 'başka lota birleşti' : l.durum !== 'acik' ? 'iptal edildi' : h !== undefined && 'engel' in h ? h.engel : null;
    if (neden !== null) sonuc.set(l.id, { no: l.uretimLotNo!, neden, hataliKaydiId: neden === KART_HATALI_LOT ? hatalilar.get(l.id) ?? null : null });
  }
  return sonuc;
}

// 5346: Basılacaklar'ın sorduğu: lotun kartı basılabilir mi, basılabiliyorsa lotun kâğıdı üretim etiketiyle karşılanmış mı. etiketIdler: Etiket
// Merkezi'nin basılmış saydığı üretim etiketleri. Lotun adımları yalnız basılmış etiketi varsa okunur.
export type MalzemeKartiHali = 'basilmaz' | 'basilir' | 'etiketli';
export async function malzemeKartiHalleri(db: Db, istenen: readonly { id: number; etiketIdler: readonly number[] }[]): Promise<Map<number, MalzemeKartiHali>> {
  const basili = new Set(istenen.flatMap((x) => x.etiketIdler));
  const lotlar = (await lotlariEmriyle(db, await sorgular.refakatPartileriBul(db, [...new Set(istenen.map((x) => x.id))]))).filter(acikLotMu);
  const haller = await kartHalleri(db, lotlar);
  const etiketler = basili.size === 0 ? [] : (await etiketSorgulari.lotlarinUretimEtiketleri(db, lotlar.map((l) => l.id))).filter((e) => basili.has(e.id));
  const sonuc = new Map<number, MalzemeKartiHali>();
  for (const l of lotlar) {
    const h = haller.get(l.id)!;
    const etiketli = 'satirlar' in h && await etiketleriKarsiliyor(db, l, h.satirlar, etiketler.filter((e) => e.lotId === l.id));
    sonuc.set(l.id, 'engel' in h ? 'basilmaz' : etiketli ? 'etiketli' : 'basilir');
  }
  return sonuc;
}
// Lotların üretim etiketi kimlikleri; basılıp basılmadığına Etiket Merkezi bakar.
export const uretimLotlarininEtiketleri = async (db: Db, lotIdler: readonly number[]): Promise<{ lotId: number; id: number }[]> =>
  (await etiketSorgulari.lotlarinUretimEtiketleri(db, lotIdler)).map(({ lotId, id }) => ({ lotId, id }));
async function etiketleriKarsiliyor(db: Db, l: RefakatPartisiHam, satirlar: readonly KartSatiri[], etiketler: readonly etiketSorgulari.LotUretimEtiketi[]): Promise<boolean> {
  if (etiketler.length === 0 || satirlar.some((s) => s.statuId === null)) return false;
  const rota = await teslimRotasi(db, l.uretimEmriId);
  const parcalar = satirlar.map((s) => ({ malzemeId: s.malzemeId, opNo: parcaninCiktigiAdim(rota, s.statuId)?.opNo ?? null, miktar: s.miktar }));
  for (const statuId of new Set(etiketler.map((e) => e.statuId))) {
    const adimin = etiketler.filter((e) => e.statuId === statuId);
    const ilk = adimin[0]!;
    const defter = await etiketSorgulari.etikettenSonrasi(db, l.id, ilk.id);
    if (etiketKarsiliyor(parcalar, {
      opNo: ilk.cikisOpNo, malzemeId: ilk.malzemeId, miktar: adimin.reduce((t, e) => t + binde(e.miktar), 0n),
      yeniIslenen: binde(defter.yeniIslenen), islenmisFarki: binde(defter.islenmisFarki),
    })) return true;
  }
  return false;
}
// Lotun basılmamış olanlar dahil bütün üretim etiketleri kartın yerine geçiyor mu; etiket açılırken söylenen ileti bunu okur.
export async function lotEtiketleKarsilandi(db: Db, partiId: number | null): Promise<boolean> {
  const lotId = partiId === null ? null : await etiketSorgulari.partininLotu(db, partiId);
  if (lotId === null) return false;
  const etiketIdler = (await etiketSorgulari.lotlarinUretimEtiketleri(db, [lotId])).map((e) => e.id);
  return (await malzemeKartiHalleri(db, [{ id: lotId, etiketIdler }])).get(lotId) === 'etiketli';
}
async function yoldakiLot(db: Db, teslimId: number): Promise<Kart> {
  const [e] = await teslimEtiketleri(db, [teslimId]);
  const t = (await sorgular.teslimBul(db, teslimId))!;
  // Etiketli pay teslim etiketinden düşer; kart lotun bütün adedini yazar.
  return { malzemeId: t.malzemeId, miktar: t.miktar, statuAd: e!.statuAd, kaynak: e!.kaynak, hedef: e!.hedef, gonderenAd: e!.gonderenAd, gonderim: e!.gonderim };
}
// Lotta hammadde kaldıkça kart onu yazar; hammadde bitince lotun çıkan parçasıdır. Adet yalnız o malzemenin aynı yer ve aynı adımdaki
// payıdır: iki adımın parçası tek sayıda toplanmaz.
async function duranLot(db: Db, l: RefakatPartisiHam, satirlar: readonly KartSatiri[]): Promise<Kart> {
  const ilk = kartSatiri(satirlar, l.malzemeId)!;
  const stok = satirlar.filter((s) => s.malzemeId === ilk.malzemeId && s.konumId === ilk.konumId && s.statuId === ilk.statuId);
  const malzemeId = ilk.malzemeId;
  const miktar = bindenMetin(stok.reduce((a, s) => a + s.miktar, 0n));
  const son = await sorgular.lotunGelisi(db, l.id);
  const [gelis] = son.teslimId === null ? [] : await teslimEtiketleri(db, [son.teslimId]);
  const kisi = gelis === undefined ? { gonderenAd: (await kisiAdlari(db, [son.kisiId])).get(son.kisiId) ?? null, gonderim: l.kayitZamani }
    : { gonderenAd: gelis.gonderenAd, gonderim: gelis.gonderim };
  const adimlar = await teslimRotasi(db, l.uretimEmriId, ilk.statuId !== null);
  const uc = (await sorgular.teslimUclari(db, [ilk.konumId]))[0];
  const istasyonAd = await istasyonAdlari(db, [...new Set(adimlar.flatMap((a) => (a.istasyonId === null ? [] : [a.istasyonId])))]);
  const adimUcu = (a: TeslimRotaAdimi | null): Uc => ({ ad: a === null ? '' : (a.istasyonId === null ? undefined : istasyonAd.get(a.istasyonId)) ?? a.ad, opNo: a?.opNo ?? null, depo: false, sevk: false });
  if (ilk.statuId !== null) {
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
