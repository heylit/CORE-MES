import { createHash } from 'node:crypto';
import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma } from '#cekirdek/hata.ts';
import { ozetliKilitAl } from '#cekirdek/kilit.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { KopmaEngeli, KopmaOnizlemesi } from '#paylasilan/sozlesme/smartes-devralma.ts';
import {
  type DevralmaKaydi, devralmaOku, devreyeStogunuKilitle, emirNolari, emriBirak, kopmaDurumu, kopmayiYaz,
} from '../uretim-emirleri/disari.ts';
import { acilisAni, bekleyenleriBirak, DEVRALMA_DEGISTI, hareketSayisi, hesapla, yoneticiDenetle } from './devralma.ts';
import { ADET_YOK } from './devralma-kurallar.ts';
import { yenidenAl, type YenidenAlim, yenidenAlimKarari } from './servis.ts';
import { alimGrubuKilidi } from './sorgular.ts';
import { emrinGruplari, kuyruguKapat, kuyruguKilitle } from './sorgular/devralma/sorgular.ts';
import { aynayiBirak, bagliSatirlar, surenleriYenidenBaslat, surenSatirlar } from './sorgular/kopma/sorgular.ts';

// 4850: SmartES emrinin bağını koparıp aynı SmartES işini baştan alma. Eski emir sayımlarıyla arşive gider; aynı SmartES satırları SmartES'in o anki
// adediyle yeni emre bağlanır, yalnız sonraki artış yazılır. Tek işlemdir: yeni emir açılamazsa eski emir aynen kalır. SmartES'e hiçbir şey yazılmaz.
export const KOPMA_EMIR_YOK = "Bağ koparılamaz: SmartES'ten gelmiş, açık bir emir olmalı.";
export const KOPMA_BAGSIZ = "Emrin SmartES'te bağlı satırı yok; baştan alınacak iş yok.";
export const KOPMA_COK_IS = "Emrin adımları birden çok SmartES iş emrinden geliyor; tek yeni emirle baştan alınamaz.";
export const FAZLA_ONAYI = "CORE'da SmartES'ten fazla yazılmış adet yeni emre taşınmaz; kutuyu işaretleyin.";
const ISTEK_NOTU = 'Emrin SmartES bağı koparıldı.';

async function kopmaHesabi(db: Db, k: Kullanici, kayit: DevralmaKaydi, acilis: Date, kilit: boolean) {
  const idler = kayit.adimlar.map((a) => a.id);
  const h = await hesapla(db, kayit, acilis);
  const durum = await kopmaDurumu(db, kayit, kilit);
  const satirlar = await bagliSatirlar(db, idler);
  const gruplar = await emrinGruplari(db, idler);
  const opNolar = new Map(kayit.adimlar.map((a) => [a.id, a.opNo]));
  const alim: YenidenAlim | null = gruplar.length !== 1 || kayit.emir.malzemeNo === null ? null : {
    grup: gruplar[0]!, malzemeId: kayit.emir.malzemeNo, projeId: kayit.emir.projeId, onceki: new Map(satirlar.map((x) => [x.smartesId, opNolar.get(x.isEmriId)!])),
  };
  const karar = alim === null ? null : await yenidenAlimKarari(db, k, alim);
  const bagli = new Set(satirlar.map((x) => x.isEmriId));
  const adimlar = h.adimlar.filter((a) => bagli.has(a.isEmriId)).map((a) => ({
    isEmriId: a.isEmriId, opNo: a.opNo, ad: a.ad, smartes: a.smartes, core: a.core, fazla: a.smartes === null ? 0 : Math.max(0, a.core - a.smartes), bekleyen: a.bekleyen, fire: a.fire,
  }));
  const engeller: KopmaEngeli[] = [
    ...durum.engeller,
    ...[
      satirlar.length === 0 ? KOPMA_BAGSIZ : gruplar.length > 1 ? KOPMA_COK_IS : null, h.okumaEngeli ?? (adimlar.some((a) => a.smartes === null) ? ADET_YOK : null),
    ].flatMap((metin) => (metin === null ? [] : [{ metin, yer: null }])),
    ...(karar !== null && 'engeller' in karar ? karar.engeller.map((metin) => ({ metin, yer: 'eksik-emirler' as const })) : []),
  ];
  const yeniAdet = karar === null || 'engeller' in karar ? null : karar.adet;
  // Özet, kişinin gördüğü ve onayladığı her sayıyı taşır.
  const ozet = createHash('sha256').update(JSON.stringify([
    kayit.emir.devralindi, engeller, yeniAdet, adimlar.map((a) => [a.isEmriId, a.smartes, a.core]), durum.araParcalar, durum.kaybolanlar, h.istek?.id ?? null,
  ])).digest('hex');
  return { h, durum, satirlar, alim, adimlar, engeller, yeniAdet, ozet };
}

export async function kopmaOnizle(db: Db, k: Kullanici, uretimEmriId: number): Promise<KopmaOnizlemesi> {
  await yoneticiDenetle(db, k);
  const kayit = await devralmaOku(db, uretimEmriId, false);
  if (kayit === null || !kayit.emir.smartesten || !kayit.emir.acik) throw bulunamadi(KOPMA_EMIR_YOK);
  const x = await kopmaHesabi(db, k, kayit, await acilisAni(db), false);
  return {
    uretimEmriId, emirNo: kayit.emir.no, engeller: x.engeller, yeniAdet: x.yeniAdet, adimlar: x.adimlar.map(({ bekleyen: _b, fire: _f, ...a }) => a),
    araParcalar: x.durum.araParcalar.map(({ oncekiOpNo, ad, statu, miktar, birim }) => ({ oncekiOpNo, ad, statu, miktar, birim })), kaybolanlar: x.durum.kaybolanlar,
    yazilamayan: x.h.kapanan.reduce((n, y) => n + y.sayimSatiri, 0), yazilamayanFire: x.h.kapanan.reduce((n, y) => n + y.fire, 0), hareket: hareketSayisi(x.h.kapanan, []), bekleyenIstek: x.h.istek !== null, ozet: x.ozet,
  };
}

// Kilit sırası devralmayla aynıdır (SmartES grubu, okunan satırlar ve kuyruk, emir); stok kilidi emirden önce alınır.
export async function kopar(
  db: Db, k: Kullanici, uretimEmriId: number, g: { gerekce: string; ozet: string; fazlaOnayi: boolean }, saat = () => new Date(),
): Promise<{ emirNo: string; yeniEmirId: number; yeniEmirNo: string }> {
  await yoneticiDenetle(db, k);
  const onceki = await devralmaOku(db, uretimEmriId, false);
  if (onceki === null || !onceki.emir.smartesten) throw cakisma(KOPMA_EMIR_YOK);
  const idler = onceki.adimlar.map((a) => a.id);
  for (const grup of await emrinGruplari(db, idler)) await ozetliKilitAl(db, alimGrubuKilidi(grup));
  await kuyruguKilitle(db, idler);
  await devreyeStogunuKilitle(db, uretimEmriId);
  const kayit = await devralmaOku(db, uretimEmriId, true);
  if (kayit === null || !kayit.emir.acik) throw cakisma(KOPMA_EMIR_YOK);
  const acilis = await acilisAni(db);
  const x = await kopmaHesabi(db, k, kayit, acilis, true);
  if (x.engeller.length > 0) throw cakisma(x.engeller[0]!.metin);
  if (x.ozet !== g.ozet || x.alim === null) throw cakisma(DEVRALMA_DEGISTI);
  if (!g.fazlaOnayi && x.adimlar.some((a) => a.fazla > 0)) throw cakisma(FAZLA_ONAYI);
  const zaman = saat();
  const suren = await surenSatirlar(db, idler);
  await bekleyenleriBirak(db, k, x.h, ISTEK_NOTU);
  await kuyruguKapat(db, idler, { acilis, zaman, hareketiKalanlar: [] });
  await emriBirak(db, k.id, kayit, x.durum);
  const adetler = new Map(x.adimlar.map((a) => [a.isEmriId, a.smartes!]));
  await aynayiBirak(db, new Map(x.satirlar.map((s) => [s.smartesId, adetler.get(s.isEmriId)!])), zaman);
  const yeniEmirId = await yenidenAl(db, k, x.alim, zaman);
  await surenleriYenidenBaslat(db, suren, zaman);
  const satir = new Map(x.satirlar.map((s) => [s.isEmriId, s.smartesId]));
  await kopmayiYaz(db, {
    eskiEmirId: uretimEmriId, yeniEmirId, gerekce: g.gerekce, kisiId: k.id, zaman, kapananSayim: x.h.kapanan.reduce((n, y) => n + y.sayimSatiri, 0), kapananHareket: hareketSayisi(x.h.kapanan, []),
    adimlar: x.adimlar.map((a) => ({ isEmriId: a.isEmriId, smartesId: satir.get(a.isEmriId)!, smartesAdet: a.smartes!, coreAdet: a.core, kapanan: a.bekleyen, kapananFire: a.fire })),
  });
  return { emirNo: kayit.emir.no, yeniEmirId, yeniEmirNo: (await emirNolari(db, [yeniEmirId])).get(yeniEmirId) ?? String(yeniEmirId) };
}
