import type { Db } from '#cekirdek/db.ts';
import { cakisma, dogrulama } from '#cekirdek/hata.ts';
import { lotListesiIhlali } from '#paylasilan/kontrol-lotu-bolme.ts';
import { adimHedefleri } from './is-emri-servis.ts';
import { KONTROL_LOTU_ILETILERI, kontrolLotuNumarasiMi, lotlarinHali, lottanAyirmaIhlali, siradakiLotNo, type KontrolLotuHali, type KontrolLotuKaydi } from './kontrol-lotu-kurallar.ts';
import type { AdimPayHatalilari, BolmeDurumu } from './kurallar.ts';
import * as s from './sorgular.ts';

// Lotun kararı ve sayımı terminalin (arkon) defterindedir; kablolama tek çözücüyle bağlar. Kayıtsızken (araç, test) lot kararsız ve sayılmamıştır.
export type KontrolLotuDurumuCozucusu = (db: Db, lotlar: readonly { isEmriId: number; no: number }[]) => Promise<ReadonlyMap<string, KontrolLotuKaydi>>;
export const kontrolLotuAnahtari = (isEmriId: number, no: number): string => `${String(isEmriId)}:${String(no)}`;
let durumCozucusu: KontrolLotuDurumuCozucusu | null = null;
export function kontrolLotuDurumuCozucusuKaydet(c: KontrolLotuDurumuCozucusu | null): KontrolLotuDurumuCozucusu | null {
  const onceki = durumCozucusu;
  durumCozucusu = c;
  return onceki;
}

export interface AdiminLotlari { lotlar: KontrolLotuHali[]; eksik: number; ayrilabilir: number }
// Lotlara bölünmüş operasyonlar; bölünmemiş operasyon haritada yoktur.
export async function kontrolLotlari(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, AdiminLotlari>> {
  const satirlar = await s.acikKontrolLotlari(db, [...new Set(isEmriIdleri)]);
  if (satirlar.length === 0) return new Map();
  const idler = [...new Set(satirlar.map((l) => l.isEmriId))];
  const hatalilar = await s.kontrolLotuHatalilari(db, idler);
  const durumlar = await durumCozucusu?.(db, satirlar) ?? new Map<string, KontrolLotuKaydi>();
  const hedefler = await adimHedefleri(db, satirlar.map((l) => l.uretimEmriId), (i) => idler.includes(i.id));
  const sonuc = new Map<number, AdiminLotlari>();
  for (const id of idler) {
    const lotlar = satirlar.filter((l) => l.isEmriId === id);
    sonuc.set(id, lotlarinHali({
      lotlar, ayrilanlar: new Map(hatalilar.filter((h) => h.isEmriId === id).map((h) => [h.no, h.adet])),
      durumlar: new Map(lotlar.flatMap((l) => { const d = durumlar.get(kontrolLotuAnahtari(id, l.no)); return d === undefined ? [] : [[l.no, d] as const]; })),
      hedef: hedefler.get(id) ?? 0, yeniNo: siradakiLotNo(await s.kontrolLotuNolari(db, id)),
    }));
  }
  return sonuc;
}
export const kontrolLotluAdimlar = async (db: Db, isEmriIdleri: readonly number[]): Promise<Set<number>> =>
  new Set((await s.acikKontrolLotlari(db, isEmriIdleri)).map((l) => l.isEmriId));
export const lotlaraBolunduMu = async (db: Db, isEmriId: number): Promise<boolean> => (await s.acikKontrolLotlari(db, [isEmriId])).length > 0;

// Sayım, ölçüm, hatalı ve karar bu kapıdan geçer: lotlara bölünmüş operasyonda lotu söylenmeyen kayıt hiçbir lota yazılamaz, kapanmış lotun kaydı
// (bağlantısı kesik terminalden) başka lota geçmez.
export async function kontrolLotuKapisi(db: Db, isEmriId: number, no: number | null): Promise<void> {
  const acik = await s.acikKontrolLotlari(db, [isEmriId]);
  if (kontrolLotuNumarasiMi(no)) {
    if (!acik.some((l) => l.no === no) && !(await kontrolLotlari(db, [isEmriId])).get(isEmriId)?.lotlar.some((l) => l.no === no)) throw cakisma(KONTROL_LOTU_ILETILERI.lotKapandi);
  } else if (acik.length > 0) throw cakisma(KONTROL_LOTU_ILETILERI.lotsuz);
}

// Bugünkü adetler satıra yazılır. Sayılan, hatalı ayrılan ya da karara bağlanan lotun adedi sonradan değişmesin diye o kayıttan önce çağrılır;
// emir kilitli olmalı.
export async function kontrolLotlariniSabitle(db: Db, isEmriId: number, kisiId: number): Promise<void> {
  const hal = (await kontrolLotlari(db, [isEmriId])).get(isEmriId);
  if (hal === undefined) return;
  const satirlar = await s.acikKontrolLotlari(db, [isEmriId]);
  for (const l of hal.lotlar) {
    const satir = satirlar.find((x) => x.no === l.no);
    if (satir === undefined) await s.kontrolLotuAc(db, { isEmriId, no: l.no, adet: l.adet, kisiId });
    else if (satir.adet !== l.adet) await s.kontrolLotuAdediYaz(db, { isEmriId, no: l.no, adet: l.adet });
  }
  for (const x of satirlar) if (!hal.lotlar.some((l) => l.no === x.no)) await s.kontrolLotuAdediYaz(db, { isEmriId, no: x.no, adet: 0 });
}

export const hatalininLotu = (payNo: number | null | undefined): number | null => (kontrolLotuNumarasiMi(payNo) ? payNo : null);
export async function lotKaydinaHazirla(db: Db, isEmriId: number, no: number | null, kisiId: number): Promise<void> {
  await kontrolLotuKapisi(db, isEmriId, no);
  if (no !== null) await kontrolLotlariniSabitle(db, isEmriId, kisiId);
}
export async function lottanAyirmayiDenetle(db: Db, isEmriId: number, no: number | null, adet: number, saglamdan: boolean): Promise<void> {
  if (no === null) return;
  const lot = (await kontrolLotlari(db, [isEmriId])).get(isEmriId)?.lotlar.find((l) => l.no === no);
  const ihlal = lot === undefined ? KONTROL_LOTU_ILETILERI.lotKapandi : lottanAyirmaIhlali(lot, adet, saglamdan);
  if (ihlal !== null) throw dogrulama(ihlal, 'adet');
}
// Lotlara bölünmüş operasyonda hatalının lotu kaydındadır; aynı makinede ve kişide birden çok lot olabilir, onlardan bulunmaz.
export const lotHatalilari = (a: AdiminLotlari | undefined): AdimPayHatalilari | null =>
  (a === undefined ? null : { paylar: a.lotlar.map((l) => ({ no: l.no, hatali: l.ayrilan, payda: l.ayrilan })), sahipsiz: 0 });
// Hatalı ayrılanın sınırı sayım ve kendi lotudur; fasona giden ve karara bağlanmış öteki lot yalnız planlamanın bölmesini sınırlar.
export const hataliBolmeDurumu = ({ lotlardanAyrilabilir: _l, ...d }: BolmeDurumu): BolmeDurumu => ({ ...d, firmayaGiden: 0 });

// Çağıran emri kilitlemiş, yetkiyi ve operasyonda kayıt bulunmadığını denetlemiştir.
export async function kontrolLotlariniAc(db: Db, isEmriId: number, uretimEmriId: number, adetler: readonly number[], kisiId: number): Promise<void> {
  const hedef = (await adimHedefleri(db, [uretimEmriId], (i) => i.id === isEmriId)).get(isEmriId) ?? 0;
  const ihlal = lotListesiIhlali(adetler, hedef);
  if (ihlal !== null) throw dogrulama(ihlal, 'adetler');
  const ilk = siradakiLotNo(await s.kontrolLotuNolari(db, isEmriId));
  await s.kontrolLotlariniKapat(db, isEmriId);
  for (const [i, adet] of adetler.entries()) await s.kontrolLotuAc(db, { isEmriId, no: ilk + i, adet, kisiId });
}
export const kontrolLotlariniBirlestir = (db: Db, isEmriId: number): Promise<unknown> => s.kontrolLotlariniKapat(db, isEmriId);
export const adimKaydiVarMi = (db: Db, isEmriId: number): Promise<boolean> => s.adimKaydiVarMi(db, isEmriId);
