import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { TALIMAT_OKUNDU } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { TalimatOkunduCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { hazirlikCozucusuKaydet } from './hazirlik.ts';
import type { HazirlikBilgisi } from './kurallar.ts';
import { TALIMAT_DEFTERI_YOK, TALIMAT_YOK, talimatOkumaHazirligi } from './kurallar.ts';
import { notAnahtari } from './sorgular/adim/sorgular.ts';

// 3968 a: "Okudum, anladım" kaydı tek yerdedir: Reçete ve Rota'nın okuma defteri (SOP okuma kaydıyla aynı). Rota bu modülü okuduğu için
// defter kablolama.ts'te ters yönde bağlanır. Talimatın kimliği iş emrine sabitlenen künyedir (malzeme, OP, sürüm); talimat yeni sürüme
// geçince eski okuma bu künyeyle eşleşmez ve onay yeniden istenir. Onay iş emri başına bir kezdir: duraklat ve devamda sorulmaz.
export interface TalimatKunyesi { malzemeNo: number; opNo: number; operasyonId: number | null; surum: number }
export interface TalimatOkumaIstegi { isEmriId: number; talimat: TalimatKunyesi }
export interface TalimatOkumasi { tamam: boolean; kisiId: number | null; an: string | null }
export type TalimatOkumaOkuyucusu = (db: Db, istek: readonly TalimatOkumaIstegi[]) => Promise<ReadonlyMap<number, TalimatOkumasi>>;
export type TalimatOkumaYazicisi = (db: Db, kullanici: Kullanici, g: TalimatOkumaIstegi) => Promise<void>;

let okuyucu: TalimatOkumaOkuyucusu | null = null;
let yazici: TalimatOkumaYazicisi | null = null;

// İş emrinin sabitlenmiş talimat künyesi; sürümü sabitlenmemiş (talimatsız) iş emri null.
async function kunye(db: Db, isEmriId: number): Promise<TalimatKunyesi | null> {
  const a = await notAnahtari(db, isEmriId);
  return a === null || a.talimatSurumu === null ? null : { malzemeNo: a.malzemeNo, opNo: a.opNo, operasyonId: a.operasyonId, surum: a.talimatSurumu };
}

async function istekler(db: Db, isEmriIdleri: readonly number[]): Promise<TalimatOkumaIstegi[]> {
  const sonuc: TalimatOkumaIstegi[] = [];
  for (const isEmriId of new Set(isEmriIdleri)) {
    const k = await kunye(db, isEmriId);
    if (k !== null) sonuc.push({ isEmriId, talimat: k });
  }
  return sonuc;
}

// Okumanın kim ve ne zaman yapıldığı (Üretim Hazırlık takip tablosunun ipucu). Talimatsız iş emri haritada yoktur.
export async function talimatOkumalari(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, TalimatOkumasi>> {
  if (okuyucu === null) return new Map();
  const istek = await istekler(db, isEmriIdleri);
  if (istek.length === 0) return new Map();
  const durum = await okuyucu(db, istek);
  return new Map(istek.map((x) => [x.isEmriId, durum.get(x.isEmriId) ?? { tamam: false, kisiId: null, an: null }]));
}

async function talimatOkumaDurumlari(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, HazirlikBilgisi>> {
  const okuma = await talimatOkumalari(db, isEmriIdleri);
  return new Map([...new Set(isEmriIdleri)].map((i) => [i, talimatOkumaHazirligi(okuma.get(i))]));
}

// Defter bağlanınca madde çözülür; bağlı değilse madde emirde aranmaz (öteki çözücüler gibi). Dönen işlev önceki hâli geri yükler (test).
export function talimatOkumaOkuyucusuKaydet(o: TalimatOkumaOkuyucusu | null): () => void {
  const onceki = okuyucu;
  const oncekiCozucu = hazirlikCozucusuKaydet(TALIMAT_OKUNDU, o === null ? null : talimatOkumaDurumlari);
  okuyucu = o;
  return () => { okuyucu = onceki; hazirlikCozucusuKaydet(TALIMAT_OKUNDU, oncekiCozucu); };
}
export function talimatOkumaYazicisiKaydet(y: TalimatOkumaYazicisi | null): () => void {
  const onceki = yazici;
  yazici = y;
  return () => { yazici = onceki; };
}

// Terminaldeki "Okudum, anladım": kişi ve an sunucudan. Aynı kişinin aynı künyeyi yeniden onaylaması defterde tek kayıttır (defterin işi).
export async function talimatOkunduYaz(db: Db, kullanici: Kullanici, isEmriId: number): Promise<TalimatOkunduCevabi> {
  if (yazici === null) throw cakisma(TALIMAT_DEFTERI_YOK);
  const k = await kunye(db, isEmriId);
  if (k === null) throw bulunamadi(TALIMAT_YOK);
  await yazici(db, kullanici, { isEmriId, talimat: k });
  return { isEmriId, surum: k.surum };
}
