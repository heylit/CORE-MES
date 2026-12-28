// 5415 D8.7: teslim alınmadan gönderilen parça. Gidişin istasyondan aldığı kadarını depo aynı kayıtta teslim almış olur; depo adına teslim
// alamayan kişi yalnız deponun elindekini gönderir. Neyin istasyondan gittiği yazılan stok hareketlerinden okunur, ikinci kez hesaplanmaz.
import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import type { DepoGonderimBilgisi } from '#paylasilan/sozlesme/stok.ts';
import { hareketsizFasonAdimi } from '../../sevkiyat/disari.ts';
import { type FasonHareketiOlayi, fasonHareketiOzeti, fasonIsEmirleri } from '../../uretim-emirleri/disari.ts';
import { kisiAdlari } from '../../kisiler/disari.ts';
import { binde, bindenMetin, FASON_ALANI, type GidisKaynagi, gidisSirasi, tamAdetSayisi } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { deponunYerleri, fasonaGidenParcalar, fasonHareketiYansit, fasonunDepodaki, gidistekiParcalar } from './dis-akis.ts';
import { type AcikDevir, alindiYaz, birakmalaraAyir, fasonYerleri, izlenenAcikDevirler } from './fason-devri.ts';
import { FASON_KALITELERI } from './fason-payi.ts';
import { gidecekMalzemeler } from './fason-hammadde.ts';
import { type FasonIsi, gonderilebilirAdet } from './fason-tasima.ts';
import { depoIstasyonlari } from './rafa.ts';

interface GidenSatir { konumId: number; malzemeId: number; statuId: number | null; partiId: number | null; depoda: boolean; miktar: bigint }
const ayniYer = (a: Pick<GidenSatir, 'konumId' | 'malzemeId' | 'statuId'>, b: Pick<GidenSatir, 'konumId' | 'malzemeId' | 'statuId'>): boolean =>
  a.konumId === b.konumId && a.malzemeId === b.malzemeId && a.statuId === b.statuId;
export const ONCE_TESLIM_ALINMALI = (adet: number): string => `Bu ${String(adet)} parçayı önce depo teslim almalı.`;

async function isiBul(db: Db, isEmriId: number): Promise<FasonIsi | null> {
  const f = (await fasonIsEmirleri(db)).find((x) => x.isEmriId === isEmriId);
  return f === undefined || f.malzemeNo === null ? null : { ...f, malzemeNo: f.malzemeNo };
}
// Sayılmadan gönderilen (4560) parça istasyonda hiç durmamıştır, teslim alınmaz. Deponun kendi istasyonundaki parça zaten deponundur.
async function istasyondanGiden(db: Db, h: { uretimEmriId: number; id: number }): Promise<GidenSatir[]> {
  const satirlar = await sorgular.gidisinIstasyonSatirlari(db, { uretimEmriId: h.uretimEmriId, hareketId: h.id });
  if (satirlar.length === 0) return [];
  const depo = await depoIstasyonlari(db);
  return satirlar.map(({ istasyonId, eksi, ...s }) => ({ ...s, depoda: depo.includes(istasyonId), miktar: binde(s.miktar) - binde(eksi) })).filter((s) => s.miktar > 0n);
}
export async function fasonHareketiniTeslimleYansit(db: Db, olay: FasonHareketiOlayi): Promise<void> {
  const h = olay.depoTeslimAlir === undefined ? null : await fasonHareketiOzeti(db, olay.hareketId);
  if (h === null || h.yon !== 'gidis') return fasonHareketiYansit(db, olay);
  // Gidişten sonra okunan açık adet, gidenle zaten küçülmüştür.
  const acik = (await sorgular.izlenenDevirler(db, [h.isEmriId])).length === 0 ? [] : (await izlenenAcikDevirler(db)).filter((d) => d.isEmriId === h.isEmriId && d.acik > 0n);
  await fasonHareketiYansit(db, olay);
  const giden = await istasyondanGiden(db, h);
  const f = giden.length === 0 ? null : await isiBul(db, h.isEmriId);
  if (f === null) return;
  const parcalar = await gidistekiParcalar(db, f.uretimEmriId, f.malzemeNo, f.isEmriId);
  const birimi = (s: GidenSatir): string => (parcalar.find((p) => p.malzemeId === s.malzemeId && p.statuId === s.statuId) ?? parcalar.find((p) => p.malzemeId === s.malzemeId))?.birim ?? '1';
  if (olay.depoTeslimAlir === true) return teslimAlinmisYaz(db, f, { kisiId: olay.kisiId, kimlik: `gidis:${String(h.id)}`, giden, acik, birimi });
  const alinmamis = giden.filter((s) => !s.depoda);
  if (alinmamis.length > 0) throw cakisma(ONCE_TESLIM_ALINMALI(gidenAdet(alinmamis, birimi)));
}
// Birleştirmede bir adet her daldan bir parçadır; adet en çok giden dalınkidir.
function gidenAdet(giden: readonly GidenSatir[], birimi: (s: GidenSatir) => string): number {
  const parcalar = giden.filter((s, i) => giden.findIndex((x) => x.malzemeId === s.malzemeId && x.statuId === s.statuId) === i);
  return Math.max(...parcalar.map((p) => Number(tamAdetSayisi(giden.filter((x) => x.malzemeId === p.malzemeId && x.statuId === p.statuId).reduce((t, x) => t + x.miktar, 0n), birimi(p), 1))));
}
// Önce bırakılmış parça gider; kalanı bırakılmadan alınmıştır, onun kaydı da burada açılır.
async function teslimAlinmisYaz(db: Db, f: FasonIsi, g: { kisiId: number; kimlik: string; giden: readonly GidenSatir[]; acik: readonly AcikDevir[]; birimi: (s: GidenSatir) => string }): Promise<void> {
  let sira = 0;
  const alindi = { kimlik: g.kimlik, elle: true, eksikNedeni: null };
  for (const s of g.giden) {
    const devirler = g.acik.filter((d) => ayniYer(d, s) && d.partiId === s.partiId);
    const birakilmis = devirler.reduce((t, d) => t + d.acik, 0n);
    await alindiYaz(db, { id: g.kisiId }, devirler, [{ partiId: s.partiId, miktar: s.miktar < birakilmis ? s.miktar : birakilmis }], new Map(), alindi);
    const dogrudan = s.miktar - birakilmis;
    if (dogrudan <= 0n || s.depoda) continue;
    // Kayıt açıldığı anda bütünüyle kapanır; açık adedi sınırlayan işin payı hiç okunmaz.
    const id = await sorgular.fasonDevriYaz(db, {
      birakmaKimligi: g.kimlik, sira: sira += 1, konumId: s.konumId, malzemeId: s.malzemeId, partiId: s.partiId, statuId: s.statuId, uretimEmriId: f.uretimEmriId, isEmriId: f.isEmriId, opNo: f.opNo,
      adimAd: f.adim === null || f.adim.trim() === '' ? null : f.adim.trim().slice(0, 120), hedefKonumId: null, miktar: bindenMetin(dogrudan), isinPayi: '0', birimMiktar: g.birimi(s), etiketId: null, kisiId: g.kisiId,
    });
    await alindiYaz(db, { id: g.kisiId }, [{ id, partiId: s.partiId, acik: dogrudan }], [{ partiId: s.partiId, miktar: dogrudan }], new Map(), alindi);
  }
}

// Gönderim penceresinin açılışında: gidiş bu parçayı istasyondan alırsa depo onu aynı kayıtta teslim almış olur. Gidişi yazılmış kalemin
// parçası yerinden çıkmıştır, sorulmaz.
type Gidecekler = Pick<DepoGonderimBilgisi, 'teslim' | 'malzemeler'>;
const BOS: Gidecekler = { teslim: null };
export async function gonderimTeslimi(db: Db, h: { birak?: string | undefined; kalemId?: number | undefined }, alir: boolean): Promise<Gidecekler> {
  const isEmriId = h.kalemId !== undefined ? await hareketsizFasonAdimi(db, h.kalemId) : h.birak?.startsWith('fason:') === true ? Number(h.birak.slice('fason:'.length))
    : h.birak === undefined ? null : await hareketsizFasonAdimi(db, Number(h.birak.split(':')[1]));
  const f = isEmriId === null ? null : await isiBul(db, isEmriId);
  if (f === null) return BOS;
  // İlk operasyonun malzemesi depodadır: bırakma ve teslim alma yoktur.
  const hamlar = await gidistekiParcalar(db, f.uretimEmriId, f.malzemeNo, f.isEmriId);
  if (hamlar[0]?.hammadde === true) {
    const adet = await gonderilebilirAdet(db, f);
    return adet > 0 ? { teslim: null, malzemeler: await gidecekMalzemeler(db, { uretimEmriId: f.uretimEmriId, isEmriId: f.isEmriId, adet }, hamlar) } : BOS;
  }
  const { yerler, gidecek } = await fasonYerleri(db, f, await izlenenAcikDevirler(db));
  const uclar = new Map((await sorgular.teslimUclari(db, yerler.map((y) => y.konumId))).map((u) => [u.konumId, u]));
  const depo = await depoIstasyonlari(db);
  const istasyondakiler = yerler.filter((y) => { const i = uclar.get(y.konumId)?.istasyonId ?? null; return i !== null && !depo.includes(i); });
  if (istasyondakiler.length === 0) return BOS;
  const adim = { uretimEmriId: f.uretimEmriId, isEmriId: f.isEmriId }, deponun = await deponunYerleri(db, adim);
  const siralar: NonNullable<DepoGonderimBilgisi['teslim']>['siralar'] = [];
  for (const p of await fasonaGidenParcalar(db, f.uretimEmriId, f.malzemeNo, f.isEmriId)) {
    const lotlar = istasyondakiler.filter((y) => y.malzemeId === p.malzemeId && y.statuId === p.statuId).flatMap((y) => y.lotlar);
    const kaliteler: GidisKaynagi[] = [];
    for (const k of FASON_KALITELERI) kaliteler.push({
      alanda: await fasonunDepodaki(db, p, adim, FASON_ALANI, k), istasyonda: lotlar.filter((l) => l.kaliteDurumu === k).reduce((t, l) => t + l.miktar, 0n), depoda: await fasonunDepodaki(db, p, adim, deponun, k),
    });
    siralar.push(gidisSirasi(kaliteler, { alir, birim: p.birim, gidecek }));
  }
  if (!siralar.some((s) => s.some((y) => y.istasyonda))) return BOS;
  const hedefler = new Map((await sorgular.teslimUclari(db, istasyondakiler.flatMap((y) => y.devirler.flatMap((d) => (d.hedefKonumId === null ? [] : [d.hedefKonumId]))))).map((u) => [u.konumId, u.ad ?? u.kod]));
  const kisiler = await kisiAdlari(db, istasyondakiler.flatMap((y) => y.devirler.map((d) => d.kisiId)));
  return { teslim: {
    alir, siralar,
    yerler: istasyondakiler.flatMap((y) => {
      const u = uclar.get(y.konumId)!, ad = u.ad ?? u.kod;
      return [
        ...birakmalaraAyir(y).map((b) => {
          const d = b.devirler[0]!;
          return { yer: d.hedefKonumId === null ? `Çıkış alanı: ${ad}` : `Sevkiyat alanı: ${hedefler.get(d.hedefKonumId)!}`, adet: b.adet, birakan: kisiler.get(d.kisiId) ?? null };
        }),
        ...(y.birakilabilir > 0 ? [{ yer: `${ad} (bırakılmadı)`, adet: y.birakilabilir, birakan: null }] : []),
      ];
    }),
  } };
}
