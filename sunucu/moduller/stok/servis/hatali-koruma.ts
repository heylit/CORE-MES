import type { Db } from '#cekirdek/db.ts';
import { dogrulama } from '#cekirdek/hata.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { istasyonAdlari } from '../../istasyonlar/disari.ts';
import { hataliGirdileri, isEmriPlanBilgileri } from '../../uretim-emirleri/disari.ts';
import { hataliEngeli, hataliLotEngeli, type EngelHatalisi, type HataliEylem } from '../hatali-koruma-kurallar.ts';
import { binde, bindenMetin } from '../kurallar.ts';
import { eksidekiPay, geridenAra, girdiKalemleri, hataliPayiDagit, hataliPayiLottaMi, type HataliPayi } from '../malzeme-karti-kurallar.ts';
import * as sorgular from '../sorgular.ts';
import * as etiketSorgulari from '../sorgular/etiket/sorgular.ts';
import { topluOkumaKapsaminda } from './adim-okumasi.ts';
import { ucHane } from './rezerv-emri.ts';
import { adimGelenYollari, adimGirdiPayi, adimlariHazirla } from './adim-plani.ts';

// Lotların stoğunda duran hatalı parça payları. Pay, kaydın kendi emrinde ve adımında sayımın düşeceği girdidir; kalite kararı ve rework
// payı da onu kullanır (adimGirdiPayi); o hâlde yoksa parçanın geldiği yolda geriye aranır (5348). Sorgu sayısı lot sayısıyla büyümesin diye kayıtlar ve adımları baştan okunur.
export interface KayitPayi extends HataliPayi { kayitId: number; kayitAdedi: number; karar: string | null; uretimEmriId: number; hataliLotNo: string; istasyonId: number | null }
export async function hataliPaylari(db: Db, lotIdler: readonly number[]): Promise<Map<number, KayitPayi[]>> {
  const sonuc = new Map<number, KayitPayi[]>();
  const baglar = await etiketSorgulari.lotlarinHatalilari(db, lotIdler);
  if (baglar.length === 0) return sonuc;
  const girdiler = await hataliGirdileri(db, [...new Set(baglar.map((b) => b.hataliKaydiId))]);
  const hurdalar = [...new Set(girdiler.flatMap((k) => (k.karar === 'hurda' ? [k.hedefEmirId] : [])))];
  const acik = new Map((await etiketSorgulari.kararHurdasininEksileri(db, hurdalar)).map((x) => [`${String(x.uretimEmriId)}|${String(x.malzemeId)}`, binde(x.miktar)]));
  const eksili = new Set([...acik.keys()].map((a) => Number(a.split('|')[0])));
  const kayitlar = new Map(girdiler.filter((k) => hataliPayiLottaMi(k.karar) || (k.karar === 'hurda' && eksili.has(k.hedefEmirId))).map((k) => [k.id, k]));
  if (kayitlar.size === 0) return sonuc;
  const planlar = await isEmriPlanBilgileri(db, [...new Set([...kayitlar.values()].map((k) => k.isEmriId))]);
  const konumlar = new Map((await sorgular.istasyonKonumlari(db, [...new Set([...planlar.values()].flatMap((p) => (p.istasyonId === null ? [] : [p.istasyonId])))])).map((k) => [k.istasyonId, k.konumId]));
  return topluOkumaKapsaminda(db, async () => {
    await adimlariHazirla(db, [...new Set([...kayitlar.values()].flatMap((k) => k.girdiler.map((g) => g.isEmriId)))]);
    const lotlarin = new Map<number, Map<string, bigint>>();
    for (const b of baglar) {
      const lotun = lotlarin.get(b.lotId) ?? new Map(acik);
      lotlarin.set(b.lotId, lotun);
      const k = kayitlar.get(b.hataliKaydiId);
      if (k === undefined) continue;
      const istasyonId = planlar.get(k.isEmriId)?.istasyonId ?? null;
      const konumId = istasyonId === null ? null : konumlar.get(istasyonId) ?? null;
      for (const g of k.girdiler) {
        const hepsi = geridenAra(girdiKalemleri(await adimGirdiPayi(db, k.uretimEmriId, g.isEmriId, g.adet) ?? []), await adimGelenYollari(db, k.uretimEmriId, g.isEmriId, g.adet));
        const pay = k.karar !== 'hurda' ? hepsi
          : hepsi.map((p) => ({ ...p, miktar: eksidekiPay(p.miktar, lotun, `${String(k.hedefEmirId)}|${String(p.malzemeId)}`) })).filter((p) => p.miktar > 0n);
        sonuc.set(b.lotId, [...sonuc.get(b.lotId) ?? [], ...pay.map((p) => ({ ...p, konumId, adet: g.adet, kayitId: k.id, kayitAdedi: k.adet, karar: k.karar, uretimEmriId: k.uretimEmriId, hataliLotNo: b.hataliLotNo, istasyonId }))]);
      }
    }
    return sonuc;
  });
}

// ---- 5427: hatalının ana lotta duran payı gönderilmez ------------------------------------------------------------------------------------
// İstasyonu olmayan adımda ayrılıp red kararı verilmiş parçayı stoktan çıkaracak yol yoktur; payı tutulursa lot kilitli kalırdı.
// Hurdası yazılmış parça tutulmaz: malzemesinin görünen payı önceki operasyon sayılınca düşer.
const korunan = (p: KayitPayi): boolean => p.karar !== 'hurda' && (p.karar !== 'red' || p.istasyonId !== null);
type LotStogu = sorgular.UretimLotuStokHam;
interface LotHatalisi { stok: LotStogu[]; paylar: KayitPayi[]; kalan: bigint[]; dusen: { pay: KayitPayi; satir: number; miktar: bigint }[] }
const dagit = (stok: LotStogu[], paylar: KayitPayi[]): LotHatalisi => ({ stok, paylar, ...hataliPayiDagit(stok.map((s) => ({ ...s, miktar: binde(s.miktar) })), paylar) });
async function lotHatalilari(db: Db, lotIdler: readonly number[]): Promise<Map<number, LotHatalisi>> {
  const paylar = [...await hataliPaylari(db, lotIdler)].map(([lotId, p]) => [lotId, p.filter(korunan)] as const).filter(([, p]) => p.length > 0);
  if (paylar.length === 0) return new Map();
  const stok = await sorgular.uretimLotlariStogu(db, paylar.map(([lotId]) => lotId));
  return new Map(paylar.map(([lotId, p]) => [lotId, dagit(stok.filter((s) => s.lotId === lotId), p)]));
}

export interface StokYeri { malzemeId: number; konumId: number; partiId: number | null; statuId: number | null; kaliteDurumu: KaliteDurumu }
const ayniYer = (a: StokYeri, b: StokYeri): boolean =>
  a.malzemeId === b.malzemeId && a.konumId === b.konumId && a.partiId === b.partiId && a.statuId === b.statuId && a.kaliteDurumu === b.kaliteDurumu;

// Bakiyeyi yerinden çıkaran her yol bunu seçerek çağırır; 'serbest' parçanın hatalısıyla birlikte kaldığı yollardır (lot birleştirme).
// hedefKonumId: hatalının ayrıldığı istasyona dönen parçada o istasyonun payı tutulmaz, yoksa depoya verilmiş hatalı kaliteye gidemezdi.
export type HataliDenetimi = 'serbest' | { hedefKonumId: number | null };
// Kaynak satır kilitlendikten sonra okunur: karar, kaliteye teslim ve yeni ayırma aynı satırı kilitler.
export const hataliyiKoru = (db: Db, y: StokYeri, miktar: bigint, eylem: HataliEylem, hedefKonumId: number | null): Promise<void> => koru(db, y, miktar, eylem, hedefKonumId, false);
// Bütün verilen lot: içinde hatalı varken bir kısmı da verilemez.
export const hatalisizLotOlsun = (db: Db, y: StokYeri, miktar: bigint): Promise<void> => koru(db, y, miktar, 'verilemez', null, true);
async function koru(db: Db, y: StokYeri, miktar: bigint, eylem: HataliEylem, hedefKonumId: number | null, butun: boolean): Promise<void> {
  const lot = y.partiId === null ? undefined : (await sorgular.partilerinLotlari(db, [y.partiId]))[0];
  if (lot === undefined) return;
  // Çıkış, kararı verilmiş parçayı hatalının kendi lotundan da düşer (karantinadan imha).
  const lotEngeli = eylem === 'çıkarılamaz' ? null : hataliLotEngeli(lot);
  if (lotEngeli !== null) throw dogrulama(lotEngeli, 'miktar');
  const okunan = (await lotHatalilari(db, [lot.lotId])).get(lot.lotId);
  if (okunan === undefined) return;
  const h = hedefKonumId === null ? okunan : dagit(okunan.stok, okunan.paylar.filter((p) => p.konumId !== hedefKonumId));
  const satir = h.stok.findIndex((s) => ayniYer(s, y));
  const tutulan = h.dusen.filter((d) => d.satir === satir).map((d) => d.pay);
  if (satir < 0 || tutulan.length === 0) return;
  const yolda = binde(await sorgular.yoldaAyrilan(db, y.malzemeId, y.konumId, y.partiId, y.statuId, y.kaliteDurumu));
  const enCok = h.kalan[satir]! - yolda;
  if (miktar <= enCok) return;
  const kayitlar = [...new Map(tutulan.map((p) => [p.kayitId, p])).values()];
  const adlar = await istasyonAdlari(db, [...new Set(kayitlar.flatMap((p) => p.istasyonId ?? []))]);
  const hatalilar = kayitlar.map((p): EngelHatalisi => ({
    lotNo: p.hataliLotNo, adet: p.kayitAdedi, karar: p.karar, yer: p.konumId === null ? 'istasyonsuz' : p.konumId === y.konumId ? 'burada' : { istasyon: p.istasyonId === null ? '' : adlar.get(p.istasyonId) ?? '' },
  }));
  throw dogrulama(hataliEngeli({
    hatalilar, enCok: enCok > 0n && !butun ? bindenMetin(enCok) : null, eylem,
    yoldaki: enCok < 0n ? (await sorgular.uretimLotuYoldakiTeslimi(db, lot.lotId))?.no ?? null : null,
    cikan: await sorgular.hatalidanSonraCikan(db, lot.lotId, kayitlar.map((p) => p.kayitId)),
  }), 'miktar');
}

// Reddedilip kaliteye gitmemiş, bu istasyonda duran kayıtlar: payı kendi lotunda ya da hâlâ ana lotta.
export async function istasyondakiRedler(db: Db, konumId: number): Promise<number[]> {
  const partiler = (await sorgular.konumunIsBakiyeleri(db, konumId)).flatMap((b) => (binde(b.miktar) > 0n ? b.partiId ?? [] : []));
  const lotlar = await sorgular.partilerinLotlari(db, [...new Set(partiler)]);
  const eskiler = [...(await lotHatalilari(db, [...new Set(lotlar.map((l) => l.lotId))])).values()]
    .flatMap((h) => h.dusen.filter((d) => d.pay.karar === 'red' && d.pay.konumId === konumId && h.stok[d.satir]!.konumId === konumId).map((d) => d.pay.kayitId));
  return [...new Set([...await sorgular.konumdakiRedKayitlar(db, konumId), ...eskiler])];
}

export interface SatirHatalisi { istasyonId: number | null; konumId: number | null; miktar: bigint }
// Listelenen satırların miktarından hatalının payı düşülür; hatali, satırdan düşülenin ayrıldığı istasyonlardır. Aynı bakiye birden çok işe
// bölünmüşse pay önce hatalının işinden düşer. Satırların sırası, hatalısı olmayanın miktarı aynen kalır.
export async function hatalisiDusulmus<S extends StokYeri & { miktar: string; uretimEmriId: number | null }>(db: Db, satirlar: readonly S[]): Promise<(S & { hatali: SatirHatalisi[] })[]> {
  const sonuc = satirlar.map((satir) => ({ satir, kalan: binde(satir.miktar), hatali: [] as SatirHatalisi[] }));
  const lotlar = await sorgular.partilerinLotlari(db, [...new Set(satirlar.flatMap((s) => s.partiId ?? []))]);
  for (const h of (await lotHatalilari(db, lotlar.map((l) => l.lotId))).values()) {
    for (const { pay, satir, miktar } of h.dusen) {
      const isinki = (x: { satir: S }): number => Number(x.satir.uretimEmriId === pay.uretimEmriId);
      let borc = miktar;
      for (const x of sonuc.filter((y) => ayniYer(y.satir, h.stok[satir]!)).sort((a, b) => isinki(b) - isinki(a))) {
        const alinan = x.kalan < borc ? x.kalan : borc;
        if (alinan <= 0n) continue;
        x.kalan -= alinan;
        borc -= alinan;
        const ayni = x.hatali.find((y) => y.istasyonId === pay.istasyonId);
        if (ayni === undefined) x.hatali.push({ istasyonId: pay.istasyonId, konumId: pay.konumId, miktar: alinan });
        else ayni.miktar += alinan;
      }
    }
  }
  return sonuc.map(({ satir, kalan, hatali }) => ({ ...satir, ...(hatali.length === 0 ? {} : { miktar: ucHane(kalan) }), hatali }));
}
