// 5818: dönen parçanın yerine açılan üretim emri. Üretim emirleri ve Stok bu modülü ithal ettiğinden emir ve serbest stok çözücüyle gelir (kablolama).
import type { Db } from '#cekirdek/db.ts';
import { cakisma, dogrulama } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { iadeYerineEmriAdedi, type IadeYerineHesabi } from '#paylasilan/iade-yerine-emri.ts';
import type { SiparisIadeleriCevabi } from '#paylasilan/sozlesme/siparis-iadesi.ts';
import { gitmemisYerineUretimi } from './kurallar.ts';
import type { KalemIadeleri } from './okuma.ts';

type Uretim = NonNullable<SiparisIadeleriCevabi['kalemler'][number]['uretim']>;
export interface IadeYerineEmirOzeti { satirId: number; emirId: number; emirNo: string; durum: Uretim['emirler'][number]['durum']; acilma: string; biten: number; acik: number; acikIsler: readonly unknown[] }
export interface IadeYerineCozuculeri {
  uretimler: (db: Db, satirIdleri: readonly number[]) => Promise<IadeYerineEmirOzeti[]>;
  // Emrin buradan neden açılamayacağı; null ise açılır.
  engel: (db: Db, siparisId: number, satirId: number) => Promise<string | null>;
  acabilir: (kullanici: Kullanici) => boolean;
  // Siparişin projesindeki bütün siparişler, numara sırasıyla: emir açılışı da bu sırayla kilitler.
  kilitle: (db: Db, siparisId: number) => Promise<void>;
  ac: (db: Db, kullanici: Kullanici, g: { siparisId: number; satirId: number; adet: number }) => Promise<{ emirNo: string; uyarilar: string[] }>;
  // Depodaki serbest adet; bu kalemin yenisi için beklenen pay düşülmez.
  serbest: (db: Db, kalem: { satirId: number; malzemeNo: number }) => Promise<number>;
}
let cozuculer: (() => IadeYerineCozuculeri) | null = null;
export function iadeYerineCozuculeriKaydet(c: (() => IadeYerineCozuculeri) | null): void { cozuculer = c; }

export const YERINE_KARARSIZ = 'Üretim emri yalnız yenisi gönderilecek adet için açılır.';
export const YERINE_URETILMEZ = 'Üretim emri yalnız üretilen kalemde ve onaylı siparişte açılır.';
export const YERINE_ADEDI_DEGISTI = 'Üretim emrinin adedi bu sırada değişti; sayfayı yenileyip yeniden deneyin.';

interface Kalem { id: number; siparis_id: number; malzeme_no: number; miktar: string; karsilama: string }
const hesabi = (kalem: Kalem, iade: KalemIadeleri, emirler: readonly IadeYerineEmirOzeti[]): IadeYerineHesabi => ({
  gonderilecek: iade.gonderilecek, ek: iade.ek, bosluk: Number(kalem.miktar) - iade.emirdenGiden, dogrudan: iade.giden - iade.emirdenGiden,
  emirdeki: gitmemisYerineUretimi(
    emirler.filter((e) => e.satirId === kalem.id),
    iade.sevkler.flatMap((s) => (s.emirden ? [] : [{ adet: Number(s.adet), zaman: s.zaman }]))),
});

// Üretilen kalemlerin yerine emirleri ve kutunun sayıları; öteki kalem haritada yoktur. Serbest stok yalnız karar verilebilen siparişte okunur.
export async function yerineUretimleri(db: Db, kalemler: readonly Kalem[], iadeler: ReadonlyMap<number, KalemIadeleri>, onayli: boolean): Promise<Map<number, Uretim>> {
  const c = cozuculer?.() ?? null;
  const uretilen = kalemler.filter((k) => k.karsilama === 'uret' && iadeler.has(k.id));
  if (c === null || uretilen.length === 0) return new Map();
  const emirler = await c.uretimler(db, uretilen.map((k) => k.id));
  const sonuc = new Map<number, Uretim>();
  for (const k of uretilen) {
    const engel = onayli ? await c.engel(db, k.siparis_id, k.id) : null;
    sonuc.set(k.id, {
      ...hesabi(k, iadeler.get(k.id)!, emirler), engel,
      serbest: onayli ? await c.serbest(db, { satirId: k.id, malzemeNo: k.malzeme_no }) : null,
      emirler: emirler.filter((e) => e.satirId === k.id).map((e) => ({ id: e.emirId, no: e.emirNo, durum: e.durum, adet: e.biten + e.acik, acik: e.acikIsler.length > 0 })),
    });
  }
  return sonuc;
}
export const yerineEmriAcabilir = (kullanici: Kullanici): boolean => cozuculer?.().acabilir(kullanici) === true;
export const yerineKilidi = async (db: Db, siparisId: number): Promise<void> => { await cozuculer?.().kilitle(db, siparisId); };
// Bitmemiş yerine emirlerinin numaraları: kalkan karardan sonra kişi emri kendisi iptal eder.
export const acikYerineEmirleri = async (db: Db, satirIdleri: readonly number[]): Promise<string[]> =>
  (await cozuculer?.().uretimler(db, satirIdleri) ?? []).filter((e) => e.acikIsler.length > 0).map((e) => e.emirNo);

// Kararla aynı işlemde açılır. Adet, yazılan karardan sonra kilit altında yeniden hesaplanır; kişinin gördüğünden farklıysa hiçbiri yazılmaz.
export async function yerineEmriAc(db: Db, kullanici: Kullanici, g: { kalem: Kalem; iade: KalemIadeleri; kararAdedi: number; gorulenAdet: number; onayli: boolean }): Promise<{ no: string; uyarilar: string[] }> {
  const c = cozuculer?.() ?? null;
  if (c === null || !g.onayli || g.kalem.karsilama !== 'uret') throw dogrulama(YERINE_URETILMEZ, 'emirAdedi');
  if (g.kararAdedi <= 0) throw dogrulama(YERINE_KARARSIZ, 'emirAdedi');
  if (iadeYerineEmriAdedi(hesabi(g.kalem, g.iade, await c.uretimler(db, [g.kalem.id]))) !== g.gorulenAdet) throw cakisma(YERINE_ADEDI_DEGISTI);
  const { emirNo, uyarilar } = await c.ac(db, kullanici, { siparisId: g.kalem.siparis_id, satirId: g.kalem.id, adet: g.gorulenAdet });
  return { no: emirNo, uyarilar };
}
