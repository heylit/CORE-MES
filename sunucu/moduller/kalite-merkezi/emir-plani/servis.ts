import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama } from '#cekirdek/hata.ts';
import type { KmEmirAdimi, KmEmirKalitesi, KmEmirPlani, KmEmirPlaniGovdesi } from '#paylasilan/sozlesme/kalite-merkezi-emir.ts';
import type { KmNumunePlani } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { kisiAdlari } from '../../kisiler/disari.ts';
import { acikEmirKimlikleri, emirAdimlari, emriStoktanOnceKilitle, isEmriOperasyonKimlikleri, isEmriOzetleri } from '../../uretim-emirleri/disari.ts';
import { lotOlcuSecimi } from '../emir-kalitesi/kurallar.ts';
import { emirKalitesi } from '../emir-kalitesi/servis.ts';
import { ilkParcaResimleri } from '../ilk-parca-olcusu/servis.ts';
import { AQL_SIKI, STUDYO_ILETILER, aqlGevsek, numunePlaniReddi, varsayilanAqlAyari, type StudyoIletisi } from '../kurallar.ts';
import { adimPlanlari, emirPlanlari, type AdimPlanlari } from '../numune-plani/servis.ts';
import { etkinAqlKurallari } from '../servis.ts';
import { kayitGovdesi, parcaBalonNolari } from '../sorgular.ts';
import { numunePlaniYaz } from '../studyo.ts';
import * as sorgular from './sorgular.ts';

const ret = (kod: StudyoIletisi, alan: string) => dogrulama(STUDYO_ILETILER[kod], alan);

// Plan değişince terminaldeki işin numune sıklığı da değişir; açık terminal ekranını yenileyen modül kalite-merkezi'ni ithal eder, burada bağlanır.
type PlanDinleyicisi = (db: Db, olay: { uretimEmriId: number }) => Promise<void>;
let dinleyici: PlanDinleyicisi | null = null;
export const emirPlaniDegistiKaydet = (d: PlanDinleyicisi | null): void => { dinleyici = d; };

interface PlanBaglami { emir: KmEmirKalitesi & { malzemeNo: number }; adim: KmEmirAdimi; planlar: AdimPlanlari }
async function baglam(db: Db, uretimEmriId: number, isEmriId: number): Promise<PlanBaglami> {
  const emir = await emirKalitesi(db, uretimEmriId);
  const adim = emir.adimlar.find((a) => a.isEmriId === isEmriId);
  if (adim === undefined) throw bulunamadi(STUDYO_ILETILER.isEmriEmirDisi);
  if (emir.malzemeNo === null || (adim.tur !== 'uretim' && adim.tur !== 'kalite')) throw ret('planOlculmez', 'isEmriId');
  const malzemeNo = emir.malzemeNo;
  return { emir: { ...emir, malzemeNo }, adim, planlar: await adimPlanlari(db, [{ isEmriId, malzemeNo, opNo: adim.opNo }]) };
}
const rotadakiYeri = ({ adim, planlar, emir }: PlanBaglami): KmEmirPlani['parcaYeri'] => {
  const rota = planlar.rota.get(emir.malzemeNo) ?? [], kimlik = planlar.kimlikler.get(adim.isEmriId) ?? null;
  const o = rota.find((x) => (kimlik === null ? x.opNo === adim.opNo : x.operasyonId === kimlik));
  return o === undefined ? null : { opNo: o.opNo, operasyonId: o.operasyonId };
};

// Plan parçaya yazılırsa planı değişecek öteki açık emirler: aynı operasyonu bitmemiş ve kendi özel planı olmayanlar.
async function etkilenenEmirler(db: Db, b: PlanBaglami, operasyonId: number): Promise<number> {
  const emirler = (await acikEmirKimlikleri(db)).filter((e) => e.malzemeNo === b.emir.malzemeNo && e.id !== b.emir.id).map((e) => e.id);
  const adimlar = (await emirAdimlari(db, emirler)).filter((a) => a.durum !== 'tamam' && a.durum !== 'iptal');
  const kimlikler = await isEmriOperasyonKimlikleri(db, adimlar.map((a) => a.isEmriId));
  const ayni = adimlar.filter((a) => kimlikler.get(a.isEmriId) === operasyonId);
  const ozel = await emirPlanlari(db, ayni.map((a) => a.isEmriId), kimlikler);
  return new Set(ayni.filter((a) => (ozel.get(a.isEmriId)?.kurallar ?? null) === null).map((a) => a.uretimEmriId)).size;
}

async function cevap(db: Db, b: PlanBaglami): Promise<KmEmirPlani> {
  const p = b.planlar.emir.get(b.adim.isEmriId), parca = b.planlar.parca.get(b.adim.isEmriId), parcaYeri = rotadakiYeri(b);
  return {
    emir: p === undefined ? null : { kurallar: p.kurallar, surum: p.surum, kisi: (await kisiAdlari(db, [p.guncelleyenId])).get(p.guncelleyenId) ?? null, zaman: p.guncellendi.toISOString() },
    parca: parca === undefined ? null : { kurallar: parca.kurallar, surum: parca.surum },
    parcaYeri, etkilenen: parcaYeri === null ? 0 : await etkilenenEmirler(db, b, parcaYeri.operasyonId),
  };
}
export const emirPlaniOku = async (db: Db, uretimEmriId: number, isEmriId: number): Promise<KmEmirPlani> => cevap(db, await baglam(db, uretimEmriId, isEmriId));

const EMIR_KILIDI = { kapandi: 'emirKapandi', iptal: 'planEmirIptal', partilerde: 'planPartilerde' } as const satisfies Record<string, StudyoIletisi>;
const ADIM_KILIDI = { ret: 'planLotRet', kararli: 'planLotKararli', bitti: 'planAdimBitti' } as const satisfies Record<string, StudyoIletisi>;

// Sıkılaştırılmış muayenedeki parçada emre özel lot kuralı, emir olmasa geçecek kuraldan gevşek olamaz.
async function gevsekse(db: Db, b: PlanBaglami, kurallar: KmNumunePlani['kurallar']): Promise<void> {
  const lotKurali = kurallar.find((k) => k.ne === 'aql'), aql = lotKurali?.aql;
  if (aql === undefined || b.adim.tur !== 'kalite' || b.adim.plan?.siddet !== AQL_SIKI) return;
  const kural = (await etkinAqlKurallari(db, [{ anahtar: '', isEmriId: b.adim.isEmriId, malzemeNo: b.emir.malzemeNo, opNo: b.adim.opNo, uretimEmriId: b.emir.id }])).get('');
  const taban = (kural?.kaynak === 'emir' ? kural.ayar.taban : kural?.ayar) ?? varsayilanAqlAyari(await kayitGovdesi(db, 'settings', 'genel'));
  if (b.adim.partiler.some((p) => aqlGevsek(p.adet, aql, taban))) throw cakisma(STUDYO_ILETILER.planSikiGevsek);
  const balonlar = ((await ilkParcaResimleri(db, [b.emir.malzemeNo])).get(b.emir.malzemeNo) ?? []).flatMap((r) => r.balonlar).filter((x) => b.adim.balonlar.includes(x.id));
  if (lotOlcuSecimi(lotKurali, true, balonlar.map((x) => ({ ...x, sinif: null }))).cikarilan) throw cakisma(STUDYO_ILETILER.planSikiGevsek);
}

export async function emirPlaniYaz(db: Db, kisiId: number, uretimEmriId: number, isEmriId: number, g: KmEmirPlaniGovdesi): Promise<KmEmirPlani> {
  // Lot kararı da emri kilitler: karar verilirken yazılan plan ya karardan önce görülür ya da reddedilir.
  await emriStoktanOnceKilitle(db, uretimEmriId);
  const b = await baglam(db, uretimEmriId, isEmriId);
  if (b.emir.kilit !== null) throw cakisma(STUDYO_ILETILER[EMIR_KILIDI[b.emir.kilit]]);
  if (b.adim.planKilidi !== null) throw cakisma(STUDYO_ILETILER[ADIM_KILIDI[b.adim.planKilidi]]);
  const eski = b.planlar.emir.get(isEmriId);
  if ((eski?.surum ?? null) !== g.emirSurumu) throw cakisma(STUDYO_ILETILER.surumDegisti);
  const yaz = (kurallar: KmNumunePlani['kurallar'] | null) => (eski === undefined
    ? sorgular.planEkle(db, { uretimEmriId, isEmriId, opNo: b.adim.opNo, operasyonId: b.planlar.kimlikler.get(isEmriId) ?? null, kurallar, kisiId })
    : sorgular.planGuncelle(db, { id: eski.id, surum: eski.surum, isEmriId, kurallar, kisiId }));
  if (g.hedef === 'parca') {
    const yer = rotadakiYeri(b);
    if (yer === null) throw ret('opRotadaYok', 'hedef');
    await numunePlaniYaz(db, kisiId, b.emir.malzemeNo, yer.opNo, g.parcaSurumu, g.kurallar ?? [], yer.operasyonId);
    if (eski !== undefined && eski.kurallar !== null && (await yaz(null)) === null) throw cakisma(STUDYO_ILETILER.surumDegisti);
  } else {
    if (g.kurallar !== null) {
      const red = numunePlaniReddi(g.kurallar, new Set(await parcaBalonNolari(db, b.emir.malzemeNo)));
      if (red !== null) throw ret(red, 'kurallar');
      await gevsekse(db, b, g.kurallar);
    }
    if ((g.kurallar !== null || eski !== undefined) && (await yaz(g.kurallar)) === null) throw cakisma(STUDYO_ILETILER.surumDegisti);
  }
  await dinleyici?.(db, { uretimEmriId });
  return emirPlaniOku(db, uretimEmriId, isEmriId);
}

// Bölünen işte kol, emre özel planla açılır; sonra iki işin planı ayrı yaşar. Kaynaklar sırayla bakılır; kolun kendi planı ezilmez.
async function planlariKopyala(db: Db, g: { kaynakEmirler: readonly number[]; hedefler: readonly number[]; kisiId: number }): Promise<void> {
  const adimlar = await emirAdimlari(db, [...g.kaynakEmirler, ...g.hedefler]);
  const kimlikler = await isEmriOperasyonKimlikleri(db, adimlar.map((a) => a.isEmriId));
  const planlar = await emirPlanlari(db, adimlar.map((a) => a.isEmriId), kimlikler);
  if (planlar.size === 0) return;
  for (const h of adimlar.filter((a) => g.hedefler.includes(a.uretimEmriId) && !planlar.has(a.isEmriId))) {
    const operasyonId = kimlikler.get(h.isEmriId) ?? null;
    const kaynak = g.kaynakEmirler.flatMap((id) => adimlar.filter((a) => a.uretimEmriId === id && a.opNo === h.opNo && (kimlikler.get(a.isEmriId) ?? null) === operasyonId))
      .map((a) => planlar.get(a.isEmriId)).find((p) => p !== undefined);
    if (kaynak !== undefined && kaynak.kurallar !== null) await sorgular.planEkle(db, { uretimEmriId: h.uretimEmriId, isEmriId: h.isEmriId, opNo: h.opNo, operasyonId, kurallar: kaynak.kurallar, kisiId: g.kisiId });
  }
}
// Hatalı parça bir kolun son adımından ayrıldıysa kaynak önce o koldur.
export async function emirBolunduPlani(db: Db, o: { uretimEmriId: number; kolEmirId: number; kisiId: number; ayrildigiIsEmriId?: number }): Promise<void> {
  const ayrildigi = o.ayrildigiIsEmriId === undefined ? undefined : (await isEmriOzetleri(db, [o.ayrildigiIsEmriId])).get(o.ayrildigiIsEmriId)?.uretimEmriId;
  await planlariKopyala(db, { kaynakEmirler: [...new Set([...(ayrildigi === undefined ? [] : [ayrildigi]), o.uretimEmriId])], hedefler: [o.kolEmirId], kisiId: o.kisiId });
}
export const emirDagitildiPlani = (db: Db, o: { uretimEmriId: number; partiler: readonly { emirId: number }[]; kisiId: number }): Promise<void> =>
  planlariKopyala(db, { kaynakEmirler: [o.uretimEmriId], hedefler: o.partiler.map((p) => p.emirId), kisiId: o.kisiId });
// Ana işin kalan adımları kola kopyalanınca planları da gelir; geri dönen kolun adımı silinir, planı emirde bekler.
export const kolAdimlariPlani = async (db: Db, o: { uretimEmriId: number; kolEmirId: number; geri: boolean; kisiId: number }): Promise<void> => {
  if (!o.geri) await planlariKopyala(db, { kaynakEmirler: [o.uretimEmriId], hedefler: [o.kolEmirId], kisiId: o.kisiId });
};
