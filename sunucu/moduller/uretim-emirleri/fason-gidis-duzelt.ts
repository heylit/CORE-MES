import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, yetkiYok } from '#cekirdek/hata.ts';
import { islemVarMi } from '#cekirdek/yetki.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { bildirimGonder } from '../bildirim/disari.ts';
import { fasonGidisiDuzeltildiBildir } from './emir-olaylari.ts';
import type { FasonGidisiDuzeltildiOlayi } from './emir-olaylari.ts';
import { fasonBaglami, fasonKarnesiniYaz, gonderimiKaldi, ustuOnceKilitle } from './is-emri-servis.ts';
import { FASON_TERS_DIS_ISLEM, FASON_TERS_GIDIS_DEGIL, FASON_TERS_TERSE, KAPANIS_KILITLI, fasonMu, fasonTersIhlali, disKontrolArdili,
} from './kurallar.ts';
import { firmaMuayeneHesabi } from './kaynakta-muayene/hesap.ts';
import { gidisKararAltinda } from './kaynakta-muayene/kurallar.ts';
import * as s from './sorgular.ts';

export const FASON_TERS_YETKI = 'Gidişi düzeltmek için fason gidiş ve stok geri alma yetkisi gerekir.';
export const FASON_TERS_HAREKET_YOK = 'Fason hareketi bulunamadı.';
export const KALEM_CIKMIS_UYARISI = 'Sevkiyat kalemi çıkmış; belgede eski adet kaldı.';

// 4410: fazla yazılmış fason gidişi silinmeden düzeltilir: fark kadar eksi adetli ters satır, düzelttiği gidişe ve nedene bağlı yazılır.
// Emir satırı gidiş ve dönüşle aynı kilitle tutulur (fasonBaglami): net, açık ve sevkiyat kalemi bu kilit altında okunur, iki ters ya da
// ters ve dönüş sırayla yazılır. Stok geri taşıması, sevkiyat kalemi ve plan işareti olay dinleyicileridir; biri reddederse hiçbiri yazılmaz.
export async function fasonGidisDuzelt(
  db: Db, kullanici: Kullanici, emirId: number, isEmriId: number, hareketId: number,
  g: { dogruAdet: number; hedefKonumId?: number | null | undefined; gerekce: string; eksiOnay?: boolean | undefined },
): Promise<{ tersHareketId: number; net: number; uyarilar: string[] }> {
  if (!islemVarMi(kullanici, 'uretim-emirleri.fason') || !islemVarMi(kullanici, 'stok.geri-al')) throw yetkiYok(FASON_TERS_YETKI);
  if (g.eksiOnay === true && !islemVarMi(kullanici, 'stok.eksi-onayla')) throw yetkiYok('Stoğu eksiye düşürme onayı yetkiniz yok; müdür onaylar.');
  await ustuOnceKilitle(db, emirId);
  const { isEmri, hepsi, durum, oncekiIsEmriId } = await fasonBaglami(db, emirId, isEmriId);
  if ((await s.kapanisBul(db, emirId))?.durum === 'tamam') throw cakisma(KAPANIS_KILITLI);
  const h = await s.fasonHareketiBul(db, hareketId);
  if (h === null) throw bulunamadi(FASON_TERS_HAREKET_YOK);
  if ((h.isEmriId as number | null) === null) throw cakisma(FASON_TERS_DIS_ISLEM);
  if (h.tersHareketId !== null) throw cakisma(FASON_TERS_TERSE);
  if (h.isEmriId !== isEmriId || h.yon !== 'gidis') throw cakisma(FASON_TERS_GIDIS_DEGIL);
  if (!fasonMu(isEmri)) throw cakisma(FASON_TERS_GIDIS_DEGIL);
  const net = (await s.gidisNetAdedi(db, hareketId)) ?? 0;
  const ihlal = fasonTersIhlali(durum, net, g.dogruAdet);
  if (ihlal !== null) throw 'alan' in ihlal ? dogrulama(ihlal.alan, 'dogruAdet') : cakisma(ihlal.cakisma);
  const adet = net - g.dogruAdet;
  const gerekce = g.gerekce.trim();
  const tersHareketId = await s.fasonHareketiEkle(db, {
    isEmriId, yon: 'gidis', adet: -adet, hurdaAdet: null, kisiId: kullanici.id, an: await s.anAl(db), tersHareketId: hareketId, gerekce,
  });
  // 5526: kararı verilmiş parça gönderilmemiş sayılamaz.
  const muayene = disKontrolArdili(hepsi, isEmri);
  if (muayene?.muayene != null && (await firmaMuayeneHesabi(db, muayene, isEmriId)).eksik > 0) throw cakisma(gidisKararAltinda(muayene.opNo));
  const olay: FasonGidisiDuzeltildiOlayi = {
    tersHareketId, gidisHareketId: hareketId, isEmriId, uretimEmriId: emirId, firmaId: isEmri.fasonFirmaId, adet, net: g.dogruAdet, kararVar: isEmri.gkkKabulAdet !== null, oncekiIsEmriId,
    hedefKonumId: g.hedefKonumId ?? null, gidisIslemi: (await s.fasonHareketiIslemi(db, hareketId)) ?? '', gidisZamani: h.zaman, eksiOnay: g.eksiOnay === true, kisiId: kullanici.id, uyarilar: [],
  };
  await fasonGidisiDuzeltildiBildir(db, olay);
  if (!gonderimiKaldi(await s.fasonHareketleriGetir(db, [isEmriId]))) await s.fasonIsEmriniBaslamamisYap(db, isEmriId);
  await s.emirSurumunuArtir(db, emirId);
  await fasonKarnesiniYaz(db, isEmri);
  if (olay.kalemCikmis === true) {
    olay.uyarilar.push(KALEM_CIKMIS_UYARISI);
    const e = await s.ustEmirBul(db, emirId);
    await bildirimGonder(db, {
      tur: 'uretim-emirleri.fason-gidis-duzeltildi',
      kayitNo: e?.emirNo ?? null, baslik: `Fason gidişi düzeltildi: ${e?.emirNo ?? String(emirId)} · OP ${String(isEmri.opNo)}`.slice(0, 200),
      metin: `${String(adet)} adet düşüldü, gidiş ${String(g.dogruAdet)} adet. Sevkiyat kalemi çıkmıştı; belgedeki adet eski kaldı. Neden: ${gerekce}`.slice(0, 500),
      haric: kullanici.id, kaynakKimlik: `fason-gidis:${String(hareketId)}`,
    });
  }
  return { tersHareketId, net: g.dogruAdet, uyarilar: olay.uyarilar };
}
