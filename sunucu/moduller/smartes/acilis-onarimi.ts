import type { Db } from '#cekirdek/db.ts';
import { cakisma, yetkiYok } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { AcilisOnarimiCevabi, AcilisOnarimiSatiri } from '#paylasilan/sozlesme/smartes.ts';
import { kisininRolleri } from '../kisiler/disari.ts';
import { isEmriOzeti, smartesAdimlari, smartesFasonOnuAdaylari, smartesFasonOnuDurumu, smartesFasonOnuYaz, type FasonOnuAdayi } from '../uretim-emirleri/disari.ts';
import * as s from './sorgular.ts';

// 4679: açılış devri onarımı. Açılış devri fason önünde bekleyen parçayı yazmadan önce alınmış emirlerde bu parça stokta yoktur. Liste
// yazılmış açılış tabanından hesaplanır; yönetici her satırı bir kez stoğa yazar. Yalnız stok girişi yazılır: fason gidişi, dönüşü ve
// bekleyen sayımlar dokunulmaz.
export const ONARIM_YALNIZ_YONETICI = 'Açılış devri onarımını yalnız yönetici yapar.';
export const ONARIM_YOK = 'Bu adımın yazılacak açılış devri yok; daha önce yazılmış ya da emir kapanmış olabilir. Listeyi yenileyin.';
export const ONARIM_DEGISTI = 'Yazılacak adet değişti; listeyi yenileyip yeniden bakın.';

const yoneticiMi = async (db: Db, k: Kullanici): Promise<boolean> => (await kisininRolleri(db, k.id)).some((r) => r.yonetici);

// Emir başına yazılmış tabanlar. Bir satırının tabanı yazılmamış emir gelmez: fark eksik veriyle hesaplanmaz (alım turu yazar).
async function emirTabanlari(db: Db): Promise<Map<number, { isEmriId: number; taban: number }[]>> {
  const satirlar = await s.yazilmisTabanlar(db);
  const baglar = await smartesAdimlari(db, satirlar.map((x) => x.smartesId));
  const sonuc = new Map<number, { isEmriId: number; taban: number }[]>();
  const eksik = new Set<number>();
  for (const x of satirlar) {
    const b = baglar.get(x.smartesId);
    if (b === undefined) continue;
    if (x.taban === null) eksik.add(b.emirId);
    else sonuc.set(b.emirId, [...(sonuc.get(b.emirId) ?? []), { isEmriId: b.isEmriId, taban: x.taban }]);
  }
  for (const id of eksik) sonuc.delete(id);
  return sonuc;
}

async function satir(db: Db, a: FasonOnuAdayi): Promise<AcilisOnarimiSatiri | null> {
  const ortak = {
    isEmriId: a.isEmriId, uretimEmriId: a.uretimEmriId, emirNo: a.emirNo, smartesNo: a.smartesNo, opNo: a.opNo, ad: a.ad, oncekiOpNo: a.oncekiOpNo, sonrakiOpNo: a.sonrakiOpNo,
    onculTabani: a.onculTabani, fasonTabani: a.fasonTabani,
  };
  const bos = { adet: null, miktar: null, birim: null, malzemeKod: null, malzemeAd: null, statuAd: null, konumAd: null, elle: 0, emirsiz: null, gidisEksigi: 0 };
  const d = await smartesFasonOnuDurumu(db, a.fark < 0 ? { ...a, adet: 0 } : { ...a, adet: a.fark });
  if (d.tur === 'stoksuz' || d.tur === 'yazilmis') return null;
  if (a.fark < 0) return { ...ortak, ...bos, engel: `OP ${String(a.oncekiOpNo)} açılışta ${String(a.onculTabani)}, fason sonrası ${String(a.fasonTabani)}: sayılar tutarsız, stoğa yazılmaz.` };
  if (d.tur === 'kurulamaz') return { ...ortak, ...bos, engel: d.neden };
  if (d.adet <= 0) return null;
  return {
    ...ortak, adet: d.adet, miktar: d.miktar, birim: d.birim, malzemeKod: d.malzemeKod, malzemeAd: d.malzemeAd, statuAd: d.statuAd, konumAd: d.konumAd, elle: d.elle,
    emirsiz: d.emirsiz, gidisEksigi: d.gidisEksigi, engel: null,
  };
}

export async function acilisOnarimi(db: Db, k: Kullanici): Promise<AcilisOnarimiCevabi> {
  if (!(await yoneticiMi(db, k))) return { gorebilir: false, satirlar: [] };
  const satirlar: AcilisOnarimiSatiri[] = [];
  for (const a of await smartesFasonOnuAdaylari(db, await emirTabanlari(db))) {
    const x = await satir(db, a);
    if (x !== null) satirlar.push(x);
  }
  return { gorebilir: true, satirlar };
}

// Emir kilitlenir ve hesap yeniden yapılır: ikinci basış girişi görür, ekranda görülenden başka adet yazılmaz.
export async function acilisOnarimiYaz(db: Db, k: Kullanici, g: { isEmriId: number; adet: number }): Promise<{ yazilan: number; uretimEmriId: number; emirNo: string; opNo: number }> {
  if (!(await yoneticiMi(db, k))) throw yetkiYok(ONARIM_YALNIZ_YONETICI);
  const emirId = (await isEmriOzeti(db, g.isEmriId))?.uretimEmriId;
  const tabanlar = emirId === undefined ? undefined : (await emirTabanlari(db)).get(emirId);
  if (emirId === undefined || tabanlar === undefined) throw cakisma(ONARIM_YOK);
  const aday = (await smartesFasonOnuAdaylari(db, new Map([[emirId, tabanlar]]), true)).find((x) => x.isEmriId === g.isEmriId);
  if (aday === undefined || aday.fark <= 0) throw cakisma(ONARIM_YOK);
  const d = await smartesFasonOnuDurumu(db, { ...aday, adet: aday.fark });
  if (d.tur === 'kurulamaz') throw cakisma(d.neden);
  if (d.tur !== 'yazilir' || d.adet <= 0) throw cakisma(ONARIM_YOK);
  if (d.adet !== g.adet) throw cakisma(ONARIM_DEGISTI);
  await smartesFasonOnuYaz(db, { ...aday, adet: aday.fark, kisiId: k.id });
  return { yazilan: d.adet, uretimEmriId: aday.uretimEmriId, emirNo: aday.emirNo, opNo: aday.opNo };
}
