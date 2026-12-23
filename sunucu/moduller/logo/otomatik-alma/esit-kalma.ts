import type { Db } from '#cekirdek/db.ts';
import type { KopruIstemcisi } from '../kopru.ts';
import type { TxAcan } from '../servis.ts';
import { farklariBul, LOGO_IPTAL_ILETILERI, terminiDolanlariDus } from './fark-kurallari.ts';
import { hataNedeni, LogodaYokHatasi } from './kurallar.ts';
import type { AynaIcerigi, OtomatikAlmaTurKaydi } from './servis.ts';
import * as s from './sorgular.ts';

// 4763 S5: sipariş olmuş belge Logo'da değişince, iptal edilince ya da silinince CORE siparişi ezilmez. Fark aynaya yazılır ve kişi görene
// kadar siparişte durur; CORE'da boş kalmış termin dolar; iptal ve silinme yalnız bağsız siparişi iptal eder, ötekinde uyarı bırakır.

// Logo'dan yeniden okunan içerik aynaya yazılır; sipariş olmuş belgede önce eskisiyle farkı bulunur. Eksiği kalmamış belgede okunamayan alan
// (null) eskisini ezmez: sonraki karşılaştırmanın dayanağı kaybolmasın.
export async function icerigiYenile(db: Db, k: OtomatikAlmaTurKaydi, kayit: s.AynaKaydi, icerik: AynaIcerigi, simdi: Date): Promise<void> {
  let ek = icerik.ek ?? {};
  if (k.farkBelgesi !== undefined && k.siparisSatirlari !== undefined && kayit.durum === 'alindi' && kayit.coreId !== null) {
    const eski = k.farkBelgesi(kayit.ek);
    const yeni = k.farkBelgesi({ ...kayit.ek, ...ek });
    if (eski !== null && yeni !== null) {
      const sipariste = await k.siparisSatirlari(db, kayit.coreId);
      await s.farklariYaz(db, kayit.id, farklariBul(kayit.farklar, eski, yeni, { sipariste, yeniSatirYazilir: kayit.eksikSatir === 0 }), simdi);
    }
    if (kayit.eksikSatir === 0) ek = Object.fromEntries(Object.entries(ek).filter(([, v]) => v !== null));
  }
  await s.icerikYaz(db, kayit.id, { ...icerik, ek });
}

// CORE'da boş kalmış termin Logo'da sonradan girildiyse siparişe yazılır. Yazılamazsa sipariş ve fark olduğu gibi kalır, kişi farkı görür.
export async function terminleriDoldur(vt: TxAcan, k: OtomatikAlmaTurKaydi, id: number, kisiId: number, simdi: Date): Promise<void> {
  if (k.terminDoldur === undefined) return;
  const doldur = k.terminDoldur;
  try {
    await vt.tx(async (db) => {
      const kayit = await s.aynaKaydi(db, id);
      if (kayit === null || kayit.durum !== 'alindi' || kayit.coreId === null) return;
      const terminler = new Map(kayit.farklar.flatMap((f) => (f.alan === 'termin' && f.eski === null && f.yeni !== null && f.ref !== null ? [[f.ref, f.yeni] as const] : [])));
      if (terminler.size === 0) return;
      const dolan = await doldur(db, { ...kayit, coreId: kayit.coreId }, terminler, kisiId);
      if (dolan.size > 0) await s.farklariYaz(db, id, terminiDolanlariDus(kayit.farklar, dolan), simdi);
    });
  } catch { /* fark aynada durur */ }
}

// Belge Logo'da iptal edildi ya da silindi: bağsız CORE siparişi iptal olur, ötekinde nedeni uyarı olarak yazılır.
export async function logodaKalkti(vt: TxAcan, k: OtomatikAlmaTurKaydi, id: number, a: { kisiId: number; silindi: boolean; simdi: Date }): Promise<void> {
  if (k.iptalEt === undefined) return;
  const iptalEt = k.iptalEt;
  const olay = a.silindi ? LOGO_IPTAL_ILETILERI.silindi : LOGO_IPTAL_ILETILERI.iptal;
  try {
    await vt.tx(async (db) => {
      const kayit = await s.aynaKaydi(db, id);
      if (kayit === null || kayit.durum !== 'alindi' || kayit.coreId === null) return;
      const { engel } = await iptalEt(db, { ...kayit, coreId: kayit.coreId }, a.kisiId, olay);
      await s.logoIptaliYaz(db, id, { uyari: engel === null ? null : LOGO_IPTAL_ILETILERI.kaldi(k.tur, olay, engel), silindi: a.silindi, simdi: a.simdi });
    });
  } catch (e) {
    await vt.tx((db) => s.logoIptaliYaz(db, id, { uyari: LOGO_IPTAL_ILETILERI.kaldi(k.tur, olay, hataNedeni(e)), silindi: a.silindi, simdi: a.simdi }));
  }
}

// Tam okumada Logo listesinde görünmeyen sipariş olmuş belgeler. Gerçek sipariş liste eksikliği yüzünden iptal edilmesin diye her biri
// Logo'dan tek tek yeniden okunur; yalnız "yok" cevabı silinme sayılır.
export async function silinenleriIsle(
  vt: TxAcan, kopru: KopruIstemcisi, k: OtomatikAlmaTurKaydi, a: { yer: { firma: number; donem: number }; from: string; refler: readonly number[]; kisiId: number; simdi: Date },
): Promise<void> {
  if (k.iptalEt === undefined) return;
  for (const kayit of await vt.tx((db) => s.logodaOlmayanAlinmislar(db, k.tur, a.yer, a.from, a.refler))) {
    try {
      await k.icerikOku(kopru, kayit);
    } catch (e) {
      if (e instanceof LogodaYokHatasi) await logodaKalkti(vt, k, kayit.id, { kisiId: a.kisiId, silindi: true, simdi: a.simdi });
    }
  }
}
