import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import type { KonumTuru, UretimeVerCevabi } from '#paylasilan/sozlesme/stok.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import { acikEmirKimlikleri, uretimEmriOzeti } from '../../uretim-emirleri/disari.ts';
import { RAFA_KABULDE_DEGIL, URETIME_VERILMEZ, bindenMetin, uretimeVerSirala, uretimeVerilirMi, type UretimeVerAdayi } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { sahibininEmirleri } from './musteri-mali.ts';
import { ilkAdimlar } from './emir-isleri.ts';
import { oneriIsaretleri } from './parti-sahibi.ts';
import { rafKullanilabilir } from './rafa.ts';
import { stokHakki } from './rezerve.ts';

// 4682: kabul alanındaki lot için ilk hammadde adımında bu malzemeyi bekleyen açık emirler. Yalnız okur: emir seçilince var olan
// "Malzeme hazırla" ve teslim penceresi çalışır; başka emre ayrılanı orada rezerveyiAsmasin ayrıca korur.
interface Aday extends UretimeVerAdayi { emirNo: string; urun: string | null; opNo: number; istek: { id: number; no: string } | null; digerMalzeme: number }

export async function uretimeVerBilgisi(db: Db, bakiyeId: number): Promise<UretimeVerCevabi> {
  const b = await sorgular.bakiyeKimlikle(db, bakiyeId);
  if (!b) throw cakisma(RAFA_KABULDE_DEGIL);
  const kalan = await rafKullanilabilir(db, b);
  const engel = !uretimeVerilirMi(b.konumTur as KonumTuru, b.kaliteDurumu, b.statuId) || kalan <= 0n ? URETIME_VERILMEZ : null;
  const adaylar = engel === null ? await bekleyenEmirler(db, b, kalan) : [];
  const o = (await malzemeOzetleri(db, [b.malzemeId])).get(b.malzemeId);
  return {
    bakiyeId: b.id, malzemeId: b.malzemeId, partiId: b.partiId, malzemeAd: o?.ad ?? o?.kod ?? null, birim: o?.birim ?? null, lotNo: b.lotNo, konumKod: b.konumKod, miktar: bindenMetin(kalan > 0n ? kalan : 0n), engel,
    emirler: uretimeVerSirala(adaylar, kalan).map((a) => ({
      emirId: a.emirId, emirNo: a.emirNo, urun: a.urun, opNo: a.opNo, istasyonAd: a.istasyonAd, teslim: a.teslim,
      eksik: bindenMetin(a.eksik), ayrilan: bindenMetin(a.ayrilan), verilebilecek: bindenMetin(a.verilebilecek), istek: a.istek, digerMalzeme: a.digerMalzeme, engel: a.engel,
    })),
  };
}

async function bekleyenEmirler(db: Db, { malzemeId, sahipFirmaId }: Pick<sorgular.BakiyeHam, 'malzemeId' | 'sahipFirmaId'>, kalan: bigint): Promise<Aday[]> {
  const emirler = await acikEmirKimlikleri(db);
  // Satın alma bu listede yazmaz; okunmaz.
  const verilebilir = await sahibininEmirleri(db, malzemeId, emirler.map((e) => e.id));
  const adimlar = (await ilkAdimlar(db, emirler.filter((e) => verilebilir.has(e.id)), () => Promise.resolve([]))).flatMap((a) => {
    const m = a.girdi.malzemeler.find((x) => x.malzemeId === malzemeId);
    return m === undefined || m.ihtiyac <= m.verilen ? [] : [{ a, m }];
  });
  const urunNo = new Map(emirler.map((e) => [e.id, e.malzemeNo]));
  const urunler = await malzemeOzetleri(db, [...new Set(adimlar.flatMap(({ a }) => urunNo.get(a.girdi.emirId) ?? []))]);
  const isaret = await oneriIsaretleri(db, [{ sahipFirmaId }], adimlar.map(({ a }) => a.girdi.emirId));
  const l: Aday[] = [];
  for (const { a, m } of adimlar) {
    const { emirId, emirNo, opNo, istasyonAd, malzemeler } = a.girdi;
    if (isaret({ sahipFirmaId }, emirId).onerilmez === true) continue;
    const e = await uretimEmriOzeti(db, emirId);
    if (e === null) continue;
    const istekler = a.acikIstekler.filter((i) => i.malzemeId === malzemeId);
    // Kalanı olan açık istek önce gelir: teslim penceresi onu karşılar.
    const istek = istekler.find((i) => i.kalan > 0n) ?? istekler[0] ?? null;
    const urun = urunler.get(urunNo.get(emirId) ?? 0);
    const h = await stokHakki(db, malzemeId, null, emirId, kalan), hak = sahipFirmaId === null ? h.bizden : h.toplam;
    l.push({
      emirId, emirNo, opNo, istasyonAd, urun: urun?.ad ?? urun?.kod ?? null, oncelik: e.oncelik, teslim: e.teslim, eksik: m.ihtiyac - m.verilen, ayrilan: m.rezerve,
      hak: hak < kalan ? hak : kalan, istenen: istek === null ? null : istek.kalan, yoldaTeslimNo: istek === null || istek.kalan > 0n ? null : istek.yoldaTeslimNo,
      istek: istek === null ? null : { id: istek.id, no: istek.no },
      digerMalzeme: istek !== null ? 0 : malzemeler.filter((x) => x.malzemeId !== malzemeId && x.ihtiyac > x.verilen && !a.acikIstekler.some((i) => i.malzemeId === x.malzemeId)).length,
    });
  }
  return l;
}
