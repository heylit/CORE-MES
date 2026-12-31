import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { malzemeOzeti } from '../../malzemeler/disari.ts';
import {
  cikisAciklamasi, cikisBirlesti, cikisEngeli, eksikDuzeldi, fazlaDuzeldi, karsilikAciklamasi, karsilikIlerledi, karsilikPayi, payFarkiBol, payMetni, sayimFarkiAciklamasi, type SayimKarsiligi,
} from '../hatali-farki-kurallar.ts';
import type { PayKalemi } from '../hatali-pay-kurallar.ts';
import { binde, bindenMetin } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import type { KaliteKarariLotu } from '../sorgular.ts';
import { duranPay, kaynakSatirlari } from './hatali-pay.ts';
import { kokeni, takilanKokenleri } from './takilan-pay.ts';
import { bakiyeDegistir, hareket, siraliKilitle } from './ortak.ts';
import { hataliKaydi, tutmaHareketiniYaz } from './tutan.ts';
import { lotaDevret, lottaDuran, lotPartisiSagla } from './uretim-lotu.ts';

// 5395: kararı bekleyen parça sayımda eksik ya da fazla yazılmış, stoktan çıkarılmış olabilir. Karar düşümü hiç ayrılmamış parça üzerinden
// yazar; pay eksik dönerse aynı parça üst lottan ikinci kez düşer. Bu yüzden pay, dönmeden önce ayrıldığı miktara tamamlanır.
interface HataliLot { id: number; lotNo: string; uretimEmriId: number; adet: number }
interface UstLot { id: number; lotNo: string; uretimEmriId: number; malzemeId: number }
interface PayFarki { malzemeId: number; statuId: number | null; beklenen: bigint; sayim: bigint; cikis: bigint; cikisTarihi: string }

async function payFarklari(db: Db, hataliId: number): Promise<PayFarki[]> {
  const duran = await duranPay(db, hataliId);
  return (await sorgular.hataliPayHareketleri(db, hataliId)).flatMap((h) => {
    const elde = duran.filter((d) => d.malzemeId === h.malzemeId && d.statuId === h.statuId).reduce((t, d) => t + d.miktar, 0n);
    const fark = payFarkiBol({ beklenen: binde(h.beklenen), duran: elde, cikis: binde(h.cikis) });
    return fark.sayim === 0n && fark.cikis === 0n ? [] : [{ malzemeId: h.malzemeId, statuId: h.statuId, beklenen: binde(h.beklenen), ...fark, cikisTarihi: h.cikisTarihi ?? '' }];
  });
}
async function metin(db: Db, hatali: HataliLot, f: PayFarki, miktar: bigint): Promise<string> {
  return payMetni(miktar, { beklenen: f.beklenen, adet: hatali.adet, birim: (await malzemeOzeti(db, f.malzemeId))?.birim ?? null });
}
// Lotun bütün satırları kilitlenir: onayı süren sayım ya bitmiş görünür ya da karardan sonra 409 alır.
async function satirlariKilitle(db: Db, lotlar: readonly number[]): Promise<void> {
  const satirlar = [];
  for (const id of lotlar) satirlar.push(...await lottaDuran(db, id, null));
  await siraliKilitle(db, ...satirlar.map(({ miktar: _miktar, ...anahtar }) => anahtar));
}

// Stoktan çıkarılan parça serbest bırakılamaz, tekrar işlenemez ve bölünemez; çıkış geri alınınca ya da parça hurdaya ayrılınca karar yürür.
export async function cikisDenetle(db: Db, hatali: HataliLot): Promise<void> {
  await satirlariKilitle(db, [hatali.id]);
  for (const f of await payFarklari(db, hatali.id)) {
    if (f.cikis > 0n) throw cakisma(cikisEngeli(hatali.lotNo, await metin(db, hatali, f, f.cikis), f.cikisTarihi));
  }
}

// Fazla, parçanın kalitede duran satırından en son düşer: kalitenin elindeki parça kararı alandır.
async function fazlaSatirlari(db: Db, hataliId: number, f: PayFarki, miktar: bigint): Promise<PayKalemi[]> {
  const kokenler = await sorgular.hataliPayiKokeni(db, hataliId);
  const yerinde = (t: PayKalemi): boolean => kokenler.some((k) => k.malzemeId === t.malzemeId && k.statuId === t.statuId && k.konumId === t.konumId);
  const satirlar = (await duranPay(db, hataliId)).filter((t) => t.malzemeId === f.malzemeId && t.statuId === f.statuId).sort((a, b) => Number(yerinde(b)) - Number(yerinde(a)));
  let kalan = miktar;
  return satirlar.flatMap((t) => {
    const alinan = t.miktar < kalan ? t.miktar : kalan;
    kalan -= alinan;
    return alinan > 0n ? [{ ...t, miktar: alinan }] : [];
  });
}
// 5563: hatalı lota geri gelen parçayı kaydı tutar, üst lota geçeni bırakır.
async function tutmaYaz(db: Db, kisiId: number, hataliId: number, hareketId: number, olay: 'tut' | 'birak'): Promise<void> {
  const kayitId = await sorgular.lotunHataliKaydi(db, hataliId);
  if (kayitId !== null) await tutmaHareketiniYaz(db, { ...hataliKaydi(kayitId), olay, hareketId, kisiId });
}
async function eksigiYaz(db: Db, kisiId: number, hatali: HataliLot, f: PayFarki, miktar: bigint, aciklama: string): Promise<void> {
  const yer = await sorgular.sonEksikYeri(db, hatali.id, f.malzemeId, f.statuId);
  if (yer === null) return;
  const hareketId = await sorgular.hareketYaz(db, hareket({
    tur: 'sayim_fazla', malzemeId: f.malzemeId, miktar: bindenMetin(miktar), kisiId, partiId: yer.partiId, partiSecimi: 'kisi', hedefKonumId: yer.konumId, hedefStatuId: f.statuId, hedefKaliteDurumu: yer.kalite, aciklama,
  }));
  await bakiyeDegistir(db, { malzemeId: f.malzemeId, konumId: yer.konumId, partiId: yer.partiId, statuId: f.statuId, kaliteDurumu: yer.kalite, fark: miktar });
  await tutmaYaz(db, kisiId, hatali.id, hareketId, 'tut');
}

// Karşılığı üst lotta bulunan eksik: sayan parçayı sağlamların arasında saymıştır, parça oradan geri gelir. Dönen, taşınan ile üst lotta
// artık bulunmayan (ilerlemiş) miktardır.
async function ustLottanAl(db: Db, kisiId: number, hatali: HataliLot, ust: UstLot, f: PayFarki, adaylar: readonly SayimKarsiligi[]): Promise<{ tasinan: bigint; ilerleyen: bigint }> {
  let [tasinan, ilerleyen] = [0n, 0n];
  for (const { aday, miktar } of karsilikPayi(-f.sayim, adaylar)) {
    const sayildigiYer = (b: { konumId: number; kaliteDurumu: string }): number => (b.konumId === aday.konumId ? 2 : 0) + (b.kaliteDurumu === aday.kalite ? 1 : 0);
    const satirlar = (await kaynakSatirlari(db, ust.id, null)).filter((b) => b.malzemeId === f.malzemeId && b.statuId === f.statuId && b.miktar > 0n).sort((a, b) => sayildigiYer(b) - sayildigiYer(a));
    const hedefParti = (await sorgular.lotPartileri(db, hatali.id)).find((p) => p.malzemeId === f.malzemeId)!.partiId;
    let kalan = miktar;
    for (const b of satirlar) {
      const alinan = b.miktar < kalan ? b.miktar : kalan;
      if (alinan <= 0n) break;
      const hareketId = await lotaDevret(db, kisiId, {
        malzemeId: f.malzemeId, konumId: b.konumId, kaynakParti: b.partiId, hedefParti, miktar: bindenMetin(alinan), uretimEmriId: hatali.uretimEmriId, aciklama: karsilikAciklamasi(aday.hareketId, hatali.lotNo),
        statuId: f.statuId, kalite: b.kaliteDurumu, hedefKalite: 'karar_bekliyor',
      });
      await tutmaYaz(db, kisiId, hatali.id, hareketId, 'tut');
      kalan -= alinan;
    }
    tasinan += miktar - kalan;
    ilerleyen += kalan;
  }
  return { tasinan, ilerleyen };
}
async function ustLotaVer(db: Db, kisiId: number, hatali: HataliLot, ust: UstLot, f: PayFarki, adaylar: readonly SayimKarsiligi[]): Promise<bigint> {
  let verilen = 0n;
  for (const { aday, miktar } of karsilikPayi(f.sayim, adaylar)) {
    const hedefParti = await lotPartisiSagla(db, kisiId, ust, f.malzemeId);
    for (const t of await fazlaSatirlari(db, hatali.id, f, miktar)) {
      const hareketId = await lotaDevret(db, kisiId, {
        malzemeId: f.malzemeId, konumId: t.konumId, hedefKonumId: aday.konumId, kaynakParti: t.partiId, hedefParti, miktar: bindenMetin(t.miktar), uretimEmriId: hatali.uretimEmriId,
        aciklama: karsilikAciklamasi(aday.hareketId, hatali.lotNo), statuId: f.statuId, kalite: t.kalite, hedefKalite: aday.kalite,
      });
      await tutmaYaz(db, kisiId, hatali.id, hareketId, 'birak');
    }
    verilen += miktar;
  }
  return verilen;
}

// Çağıran -H'yi, üst lotu ve -H'nin yoldaki teslimini kapatmıştır. Dönen, kararı verene söylenecekler. Kararsız çağrı (bölme, kaydın geri
// alınması) çıkışı önce cikisDenetle ile durdurur.
export async function payiTamamla(db: Db, kisiId: number, hatali: HataliLot, anaUst: UstLot | null, karar: KaliteKarariLotu | null): Promise<string[]> {
  const oteki = anaUst === null ? [] : await takilanKokenleri(db, hatali.id, anaUst.id), otekiLotlar = [...new Set(oteki.flatMap((o) => (o.lot === null ? [] : [o.lot.id])))];
  await satirlariKilitle(db, anaUst === null ? [hatali.id] : [hatali.id, anaUst.id, ...otekiLotlar]);
  const farklar = await payFarklari(db, hatali.id);
  if (farklar.length === 0) return [];
  const karsiliklar = anaUst === null ? [] : (await sorgular.sayimKarsiliklari(db, hatali.id, otekiLotlar)).map((k) => ({ ...k, hataliMiktar: binde(k.hataliMiktar), miktar: binde(k.miktar), kullanilan: binde(k.kullanilan) }));
  const uyarilar: string[] = [];
  for (const f of farklar) {
    // Takılan malzemenin karşılığı kendi lotunda aranır; lotsuz partide aranmaz.
    const koken = kokeni(oteki, f), ust = koken === undefined ? anaUst : koken.lot;
    if (f.cikis > 0n && karar !== 'hurda' && karar !== 'red') throw cakisma(cikisEngeli(hatali.lotNo, await metin(db, hatali, f, f.cikis), f.cikisTarihi));
    if (f.cikis > 0n) {
      if (karar === 'hurda') await eksigiYaz(db, kisiId, hatali, f, f.cikis, cikisAciklamasi(hatali.lotNo));
      uyarilar.push(cikisBirlesti(await metin(db, hatali, f, f.cikis), karar!));
    }
    if (f.sayim === 0n) continue;
    const adaylar = karsiliklar.filter((k) => k.malzemeId === f.malzemeId && k.statuId === f.statuId && k.fazla === f.sayim > 0n);
    if (f.sayim > 0n) {
      const verilen = ust === null ? 0n : await ustLotaVer(db, kisiId, hatali, ust, f, adaylar);
      for (const t of await fazlaSatirlari(db, hatali.id, f, f.sayim - verilen)) {
        await sorgular.hareketYaz(db, hareket({
          tur: 'sayim_eksik', malzemeId: f.malzemeId, miktar: bindenMetin(t.miktar), kisiId, partiId: t.partiId, partiSecimi: 'kisi', kaynakKonumId: t.konumId, kaynakStatuId: f.statuId, kaynakKaliteDurumu: t.kalite,
          aciklama: sayimFarkiAciklamasi(hatali.lotNo),
        }));
        await bakiyeDegistir(db, { malzemeId: f.malzemeId, konumId: t.konumId, partiId: t.partiId, statuId: f.statuId, kaliteDurumu: t.kalite, fark: -t.miktar });
      }
      uyarilar.push(fazlaDuzeldi(hatali.lotNo, await metin(db, hatali, f, f.sayim)));
      continue;
    }
    const { tasinan, ilerleyen } = ust === null ? { tasinan: 0n, ilerleyen: 0n } : await ustLottanAl(db, kisiId, hatali, ust, f, adaylar);
    const eksik = -f.sayim - tasinan - ilerleyen;
    if (eksik > 0n) await eksigiYaz(db, kisiId, hatali, f, eksik, sayimFarkiAciklamasi(hatali.lotNo));
    if (tasinan + eksik > 0n) uyarilar.push(eksikDuzeldi(hatali.lotNo, await metin(db, hatali, f, tasinan + eksik)));
    if (ilerleyen > 0n) {
      uyarilar.push(karsilikIlerledi(hatali.lotNo, ust!.lotNo, await metin(db, hatali, f, ilerleyen)));
      await denetimYaz(db, {
        kisiId, yontem: 'POST', yol: '/stok/uretim-lotlari/hatali-payi', parametre: {}, modul: 'stok',
        govde: { lot: hatali.lotNo, ustLot: ust!.lotNo, malzemeId: f.malzemeId, miktar: bindenMetin(ilerleyen), neden: 'parça sayımda üst lota yazılmış ve ilerlemiş; pay tamamlanmadı' },
      });
    }
  }
  return uyarilar;
}
