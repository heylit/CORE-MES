// Rework ve tekrar adımında, oradaki parçadan çok sayılan hurdanın yeri (5334).
import type { Db } from '#cekirdek/db.ts';
import { ACIK_EMIR_DURUMLARI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import {
  adimGirenSiniri,
  bolunmeAileleri,
  parcayiUsttenAlanKollar,
} from '../../uretim-emirleri/disari.ts';
import { binde, bindenMetin } from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { emirOzeti } from './adim-okumasi.ts';
import { type AdimBilgisi, adimBilgileri, adimBilgisi, adimStatusu, oncekiSayilan } from './adim-plani.ts';
import { ayrilaniIndir as satirAyrilaniniIndir, cikar, enAz, gelenHal, geriAl, kalanSatirlar, yazim } from './hurda-takasi.ts';
import { hatalininAdimi } from './hurda-yansimasi.ts';
import { sifirdan } from './miras.ts';
import { siraliKilitle } from './ortak.ts';
import { acikRezerveler, cikislariGeriAl } from './rezerve.ts';
import type { UretimYazimi } from './yazim-tipleri.ts';

type Hurda = sorgular.AileHurdasi;
const topla = (l: readonly Hurda[]): bigint => l.reduce((t, h) => t + binde(h.miktar), 0n);

// Parçanın ayrıldığı iş ile ondan hatalı ayrılan kollar; aynı işten bölünmüş kardeş partiler girmez, parçaları onlarındır.
async function parcaninIsleri(db: Db, uretimEmriId: number): Promise<number[]> {
  const ayrildigi = new Map((await bolunmeAileleri(db, [uretimEmriId], true)).map((u) => [u.id, u.ayrildigiEmirId]));
  const yol = [uretimEmriId];
  for (let ust = ayrildigi.get(uretimEmriId) ?? null; ust !== null && !yol.includes(ust); ust = ayrildigi.get(ust) ?? null) yol.push(ust);
  return [...new Set([...yol, ...(await parcayiUsttenAlanKollar(db, yol.at(-1)!, false)).map((u) => u.emirId)])];
}

// Ayrılan, işlerin elindeki parçayı aşamaz: hâlde kimseye ayrılmamış parça varken toplamdan bakılırsa hurdaya giden parçanın ayrılanı durur, sağlam her
// geri alınıp sayıldığında büyüyüp o parçayı da bu işe bağlardı.
async function ayrilaniIndir(db: Db, malzemeId: number, statuId: number, isler: readonly number[], alinan: bigint): Promise<void> {
  const elde = (await sorgular.emirlerinSatirNetleri(db, [malzemeId], isler)).reduce((t, n) => (n.statuId === statuId ? t + binde(n.net) : t), 0n);
  let fazla = enAz(alinan, await islerinAyrilani(db, { malzemeId, statuId, isler }) - sifirdan(elde));
  const kalan = alinan - sifirdan(fazla);
  for (const uretimEmriId of isler) {
    if (fazla <= 0n) break;
    fazla -= binde(await sorgular.rezerveAzalt(db, { malzemeId, statuId, uretimEmriId, miktar: bindenMetin(fazla) }));
  }
  if (kalan > 0n) await satirAyrilaniniIndir(db, malzemeId, statuId, isler, kalan);
}

// Hatalı parçanın döndüğü adım: kabul edilmiş parçanın hâli ve adıma girip sağlam sayılmayan, hatalı ayrılmayan adet. Başka adımda ve gireni bilinmeyende null.
async function dondugu(db: Db, malzemeNo: number, uretimEmriId: number, isEmriId: number, ham: AdimBilgisi | null): Promise<{ kendi: number; kalanAdet: bigint } | null> {
  const hataliOp = ham === null || adimStatusu === null ? null : await hatalininAdimi(db, isEmriId, ham);
  if (hataliOp === null || adimStatusu === null) return null;
  const { giren, sayilan } = await adimGirenSiniri(db, uretimEmriId, isEmriId);
  if (giren === null) return null;
  // Kabul edilmiş parça, hatalı ayrıldığı adımın hâlindedir; kolun rework adımının numarası o adımdan küçük olabilir.
  const kendi = await adimStatusu(db, { malzemeNo, opNo: hataliOp, uretimEmriId });
  // Hurda dışında sayılan her parça (sağlam, yeniden hatalı ayrılan) adımdan çıkmıştır.
  return kendi === null ? null : { kendi, kalanAdet: sifirdan(BigInt(giren - sayilan) * 1000n + await oncekiSayilan(db, uretimEmriId, isEmriId, 'hurda', 0n)) };
}
// Adımda o parça yokken sayılan hurda gelen hâlden istenmez: sayım, yanında duran kabul edilmiş parça varken "yetmiyor" diye durmasın.
export async function fazlayiKabuldenDus(db: Db, y: UretimYazimi, isEmriId: number, fark: bigint, miktar: bigint): Promise<bigint> {
  const emir = await emirOzeti(db, y.uretimEmriId);
  if (emir === null || emir.malzemeNo === null) return 0n;
  const yer = await dondugu(db, emir.malzemeNo, y.uretimEmriId, isEmriId, await adimBilgisi(db, isEmriId));
  if (yer === null) return 0n;
  const fazla = enAz(fark, sifirdan(await oncekiSayilan(db, y.uretimEmriId, isEmriId, 'hurda', 0n) - yer.kalanAdet));
  if (fazla <= 0n) return 0n;
  const isler = await parcaninIsleri(db, y.uretimEmriId);
  const { secilen, alinan } = await kabulEdilenler(db, y.malzemeId, y.konumId, yer.kendi, isler, (miktar * fazla) / fark);
  for (const x of secilen) await cikar(db, y, { ...x, statuId: yer.kendi });
  if (alinan > 0n) await ayrilaniIndir(db, y.malzemeId, yer.kendi, isler, alinan);
  return alinan;
}
// Hatalı parçanın döndüğü adımda hurda, adıma giren parçadan sağlam sayılmayanı aşamaz: aşan pay işin aynı istasyonda duran kabul edilmiş
// parçasındandır. Pay her değişiklikte toplamdan bulunur; sayımların sırası sonucu değiştirmez. Kabul edilmiş parça yetmezse kalanı yerinde durur.
// Dönen, gelen hâlden yeniden düşülen paydır: sağlam azalınca oraya dönen parçayla ayrılanı da geri gelir (donenAyrilansiz).
export async function reworkHurdalariniYerlestir(db: Db, kisiId: number, uretimEmriId: number): Promise<GelendenDusulen[]> {
  const dusulen: GelendenDusulen[] = [];
  const emir = await emirOzeti(db, uretimEmriId);
  if (emir === null || emir.malzemeNo === null || !(ACIK_EMIR_DURUMLARI as readonly string[]).includes(emir.durum)) return dusulen;
  const hepsi = await sorgular.reworkHurdalari(db, uretimEmriId);
  if (hepsi.length === 0) return dusulen;
  const bilgiler = await adimBilgileri(db, [...new Set(hepsi.map((h) => h.isEmriId))]);
  let isler: number[] | null = null;
  for (const [isEmriId, ham] of bilgiler) {
    const yer = await dondugu(db, emir.malzemeNo, uretimEmriId, isEmriId, ham);
    if (yer === null) continue;
    const adiminki = hepsi.filter((h) => h.isEmriId === isEmriId);
    for (const malzemeId of new Set(adiminki.map((h) => h.malzemeId))) {
      const l = adiminki.filter((h) => h.malzemeId === malzemeId), adim = await gelenHal(db, l[0]!);
      if (adim === null || adim.statuId === yer.kendi) continue;
      const fark = topla(l.filter((h) => h.statuId === adim.statuId)) - (yer.kalanAdet * adim.birim) / 1000n;
      // Binde beşe kadar fark yuvarlamadır.
      if (fark > 5n) {
        isler ??= await parcaninIsleri(db, uretimEmriId);
        await kabulEdilendenDus(db, kisiId, l.filter((h) => h.ekli && h.statuId === adim.statuId), yer.kendi, isler, fark);
      }
      else if (fark < -5n) {
        const miktar = await gelendenDus(db, kisiId, l.filter((h) => h.ekli && h.statuId === yer.kendi), adim.statuId, -fark);
        if (miktar > 0n) dusulen.push({ malzemeId, statuId: adim.statuId, miktar, isler: isler ??= await parcaninIsleri(db, uretimEmriId) });
      }
    }
  }
  return dusulen;
}
export interface GelendenDusulen { malzemeId: number; statuId: number | null; miktar: bigint; isler: readonly number[] }
export async function gelenAyrilaniniIndir(db: Db, dusulen: readonly GelendenDusulen[]): Promise<void> {
  for (const d of dusulen) if (d.statuId !== null) await ayrilaniIndir(db, d.malzemeId, d.statuId, d.isler, d.miktar);
}
const islerinAyrilani = async (db: Db, d: Omit<GelendenDusulen, 'miktar'>): Promise<bigint> =>
  [...await acikRezerveler(db, d.malzemeId, d.statuId)].reduce((t, [emir, m]) => (d.isler.includes(emir) ? t + m : t), 0n);
// Azaltılan sağlamın parçası gelen hâle ayrılanıyla döner; hurda onu hemen düşmüştür, ayrılanı durmaz.
export async function donenAyrilansiz<T>(db: Db, dusulen: readonly GelendenDusulen[], sayim: () => Promise<T>): Promise<T> {
  const onceki: bigint[] = [];
  for (const d of dusulen) onceki.push(await islerinAyrilani(db, d));
  const sonuc = await sayim();
  for (const [i, d] of dusulen.entries()) {
    let fazla = enAz(d.miktar, sifirdan(await islerinAyrilani(db, d) - onceki[i]!));
    for (const uretimEmriId of d.isler) {
      if (fazla <= 0n) break;
      fazla -= binde(await sorgular.rezerveAzalt(db, { malzemeId: d.malzemeId, statuId: d.statuId, uretimEmriId, miktar: bindenMetin(fazla) }));
    }
  }
  return sonuc;
}
// İşin istasyondaki kabul edilmiş parçasından istenen kadarının satırları, kilitlenmiş; başka işe ayrılan pay sayılmaz.
type Secilen = { secilen: { konumId: number; partiId: number | null; miktar: bigint }[]; alinan: bigint };
async function kabulEdilenler(
  db: Db, malzemeId: number, konumId: number, kendi: number, isler: readonly number[], istenen: bigint, kaynak: Parameters<typeof siraliKilitle>[1][] = [],
): Promise<Secilen> {
  const satirlar = (await kalanSatirlar(db, malzemeId, kendi, isler)).filter((n) => n.konumId === konumId && n.net > 0n);
  if (satirlar.length === 0) return { secilen: [], alinan: 0n };
  await siraliKilitle(db, ...kaynak, ...satirlar.map((n) => ({ malzemeId, konumId: n.konumId, partiId: n.partiId, statuId: kendi })));
  const baskasinin = [...await acikRezerveler(db, malzemeId, kendi)].reduce((t, [e, m]) => (isler.includes(e) ? t : t + m), 0n);
  let kalan = enAz(istenen, sifirdan(binde(await sorgular.statuToplami(db, malzemeId, kendi)) - baskasinin));
  const secilen: Secilen['secilen'] = [];
  for (const n of satirlar) {
    const b = await sorgular.bakiyeKilitle(db, malzemeId, n.konumId, n.partiId, kendi, 'serbest');
    const m = enAz(kalan, n.net, sifirdan(binde(b?.miktar ?? '0')));
    if (m <= 0n) continue;
    secilen.push({ konumId: n.konumId, partiId: n.partiId, miktar: m });
    kalan -= m;
  }
  return { secilen, alinan: secilen.reduce((t, x) => t + x.miktar, 0n) };
}
// Sonradan sayılmış yere dokunulmaz: farkı sayım kapatmıştır.
const sayilmis = async (db: Db, h: Hurda): Promise<boolean> => (await sorgular.sayilanKonumlar(db, { malzemeId: h.malzemeId, konumlar: [h.konumId], hareketId: h.id })).length > 0;

async function kabulEdilendenDus(db: Db, kisiId: number, hurdalar: readonly Hurda[], kendi: number, isler: readonly number[], fark: bigint): Promise<void> {
  let istenen = fark;
  for (const h of hurdalar) {
    if (istenen <= 0n) return;
    if (await sayilmis(db, h)) continue;
    const { secilen, alinan } = await kabulEdilenler(db, h.malzemeId, h.konumId, kendi, isler, enAz(istenen, binde(h.miktar)), [
      { malzemeId: h.malzemeId, konumId: h.konumId, partiId: h.partiId, statuId: h.statuId, kaliteDurumu: h.kaliteDurumu },
    ]);
    if (alinan <= 0n) return;
    const y = yazim(h, kisiId);
    // Dönen parça işin ayrılanıyla döner; hammadde işe ayrılı değildi, serbest döner.
    if (h.statuId === null) await geriAl(db, y, h, alinan);
    else await cikislariGeriAl(db, y, h.malzemeId, [h], alinan, 'fire');
    for (const x of secilen) await cikar(db, y, { ...x, statuId: kendi });
    await ayrilaniIndir(db, h.malzemeId, kendi, isler, alinan);
    istenen -= alinan;
  }
}
// Gelen hâlde parça kalmadıysa eksiye yazılır: sayımın geri alınması durmaz.
async function gelendenDus(db: Db, kisiId: number, hurdalar: readonly Hurda[], statuId: number | null, fark: bigint): Promise<bigint> {
  let istenen = fark;
  for (const h of hurdalar) {
    if (istenen <= 0n) break;
    if (await sayilmis(db, h)) continue;
    const m = enAz(istenen, binde(h.miktar)), y = yazim(h, kisiId);
    const yer = await sorgular.tasinanHurdaninYeri(db, h, statuId) ?? { konumId: h.konumId, partiId: null };
    // İş açıktır: kabul edilmiş parça ayrılanıyla döner.
    await cikislariGeriAl(db, y, h.malzemeId, [h], m, 'fire');
    const b = await sorgular.bakiyeKilitle(db, h.malzemeId, yer.konumId, yer.partiId, statuId, 'serbest');
    const olan = enAz(m, sifirdan(binde(b?.miktar ?? '0')));
    if (olan > 0n) await cikar(db, y, { ...yer, statuId, miktar: olan });
    if (m > olan) await cikar(db, y, { konumId: yer.konumId, partiId: null, statuId, miktar: m - olan, eksi: true });
    istenen -= m;
  }
  return fark - istenen;
}
