import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import type { KonumTuru, UretimeVerCevabi } from '#paylasilan/sozlesme/stok.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import { acikEmirKimlikleri, uretimEmriOzeti } from '../../uretim-emirleri/disari.ts';
import { RAFA_KABULDE_DEGIL, URETIME_VERILMEZ, binde, bindenMetin, uretimeVerSirala, uretimeVerilirMi, type UretimeVerAdayi } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { ilkAdimlar } from './emir-isleri.ts';
import { rafKullanilabilir } from './rafa.ts';
import { kullanilabilirStatu } from './uretim.ts';

// 4682: kabul alanındaki lot için ilk hammadde adımında bu malzemeyi bekleyen açık emirler. Yalnız okur: emir seçilince var olan
// "Malzeme hazırla" ve teslim penceresi çalışır; başka emre ayrılanı orada rezerveyiAsmasin ayrıca korur.
interface Aday extends UretimeVerAdayi { emirNo: string; urun: string | null; opNo: number; istek: { id: number; no: string } | null; digerMalzeme: number }

export async function uretimeVerBilgisi(db: Db, bakiyeId: number): Promise<UretimeVerCevabi> {
  const b = await sorgular.bakiyeKimlikle(db, bakiyeId);
  if (!b) throw cakisma(RAFA_KABULDE_DEGIL);
  const kalan = await rafKullanilabilir(db, b);
  const engel = !uretimeVerilirMi(b.konumTur as KonumTuru, b.kaliteDurumu, b.statuId) || kalan <= 0n ? URETIME_VERILMEZ : null;
  const adaylar = engel === null ? await bekleyenEmirler(db, b.malzemeId, kalan) : [];
  const o = (await malzemeOzetleri(db, [b.malzemeId])).get(b.malzemeId);
  return {
    bakiyeId: b.id, malzemeId: b.malzemeId, malzemeAd: o?.ad ?? o?.kod ?? null, birim: o?.birim ?? null, lotNo: b.lotNo, konumKod: b.konumKod, miktar: bindenMetin(kalan > 0n ? kalan : 0n), engel,
    emirler: uretimeVerSirala(adaylar, kalan).map((a) => ({
      emirId: a.emirId, emirNo: a.emirNo, urun: a.urun, opNo: a.opNo, istasyonAd: a.istasyonAd, teslim: a.teslim,
      eksik: bindenMetin(a.eksik), ayrilan: bindenMetin(a.ayrilan), verilebilecek: bindenMetin(a.verilebilecek), istek: a.istek, digerMalzeme: a.digerMalzeme, engel: a.engel,
    })),
  };
}

async function bekleyenEmirler(db: Db, malzemeId: number, kalan: bigint): Promise<Aday[]> {
  const emirler = await acikEmirKimlikleri(db);
  // Satın alma bu listede yazmaz; okunmaz.
  const adimlar = (await ilkAdimlar(db, emirler, () => Promise.resolve([]))).flatMap((a) => {
    const m = a.girdi.malzemeler.find((x) => x.malzemeId === malzemeId);
    return m === undefined || m.ihtiyac <= m.verilen ? [] : [{ a, m }];
  });
  const yolda = new Map((await sorgular.yoldaTeslimleri(db, adimlar.flatMap(({ a }) => a.acikIstekler.filter((i) => i.malzemeId === malzemeId).map((i) => i.id)))).map((t) => [t.istekId, t.no]));
  const urunNo = new Map(emirler.map((e) => [e.id, e.malzemeNo]));
  const urunler = await malzemeOzetleri(db, [...new Set(adimlar.flatMap(({ a }) => urunNo.get(a.girdi.emirId) ?? []))]);
  const l: Aday[] = [];
  for (const { a, m } of adimlar) {
    const { emirId, emirNo, opNo, istasyonAd, malzemeler } = a.girdi;
    const e = await uretimEmriOzeti(db, emirId);
    if (e === null) continue;
    const istekler = a.acikIstekler.filter((i) => i.malzemeId === malzemeId);
    // Yolda teslimi olmayan açık istek önce gelir: teslim penceresi onu kapatır.
    const istek = istekler.find((i) => !yolda.has(i.id)) ?? istekler[0] ?? null;
    const urun = urunler.get(urunNo.get(emirId) ?? 0);
    l.push({
      emirId, emirNo, opNo, istasyonAd, urun: urun?.ad ?? urun?.kod ?? null, oncelik: e.oncelik, teslim: e.teslim, eksik: m.ihtiyac - m.verilen, ayrilan: m.rezerve,
      hak: await kullanilabilirStatu(db, malzemeId, null, emirId, kalan), istenen: istek === null ? null : binde(istek.miktar), yoldaTeslimNo: istek === null ? null : yolda.get(istek.id) ?? null,
      istek: istek === null ? null : { id: istek.id, no: istek.no },
      digerMalzeme: istek !== null ? 0 : malzemeler.filter((x) => x.malzemeId !== malzemeId && x.ihtiyac > x.verilen && !a.acikIstekler.some((i) => i.malzemeId === x.malzemeId)).length,
    });
  }
  return l;
}
