import { kayitNoktasi } from '#cekirdek/db.ts';
import type { Db, Veritabani } from '#cekirdek/db.ts';
import { islemVarMi } from '#cekirdek/yetki.ts';
import { ayarSonlari, sistemAyariOku } from '../ayarlar/disari.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { kullaniciYukle } from '../kisiler/disari.ts';
import { ARSIV_YETKISI, acikSmartesAdimlari, emirArsiveAl, emirIptalEt, uretimIziVarMi, type AcikSmartesAdimi, type SmartesKapanisDurumu } from '../uretim-emirleri/disari.ts';
import {
  AYNA_AYARI, KAPANIS_KISISIZ, KAPANIS_TUR_SINIRI, SILINDI_KAPANIS_SINIRI, cokSilinenIletisi, emirKapanisKarari, satirlarKapaliMi, silindiyeDayananlar,
  type KapanisDayanagi, type KapanisKarari,
} from './kurallar.ts';
import * as s from './sorgular.ts';

const AKIS = 'is-emri-aynasi';
const KAYNAK = 'SmartES kapanışı';
const DENETIM_YOLU = '/smartes/emir-kapanisi';
const GUNLUK_ARALIGI_MS = 24 * 3_600_000;

// İptal ve arşiv düğmesinin kapısı: satırlar SmartES'te kapalı mı, CORE'a yazılmamış sayım ya da fire var mı. Bekleyen hareket durdurmaz
// (adet ve stok taşımaz; kapanıştan sonra nedeniyle kapanır).
export async function kapanisDurumu(db: Db, smartesIdleri: readonly number[], kilit: boolean): Promise<SmartesKapanisDurumu> {
  const satirlar = await s.kapanisSatirlari(db, smartesIdleri, kilit);
  if (!satirlarKapaliMi(smartesIdleri, satirlar)) return { kapali: false, bekleyenSayim: 0 };
  const bekleyen = await s.yazilmamisKayitlar(db, satirlar.map((x) => x.grup));
  return { kapali: true, bekleyenSayim: [...bekleyen.values()].reduce((t, x) => t + x.sayim, 0) };
}

function emirlereAyir(adimlar: readonly AcikSmartesAdimi[]): Map<number, AcikSmartesAdimi[]> {
  const emirler = new Map<number, AcikSmartesAdimi[]>();
  for (const a of adimlar) emirler.set(a.emirId, [...(emirler.get(a.emirId) ?? []), a]);
  return emirler;
}
const bagliSatirlar = (adimlar: readonly AcikSmartesAdimi[]): number[] => adimlar.flatMap((a) => (a.smartesId === null ? [] : [a.smartesId]));

// Aynada bütün satırları kapalı görünen açık SmartES emirleri. Ayna kapalıysa ya da ilk tam okuma bitmediyse yok.
export async function kapanacakEmirler(db: Db): Promise<number[]> {
  if (!(await sistemAyariOku(db, AYNA_AYARI)) || (await s.aynaOkumaDurumu(db)).acilisAni === null) return [];
  const emirler = emirlereAyir(await acikSmartesAdimlari(db));
  const satirlar = await s.kapanisSatirlari(db, [...emirler.values()].flatMap(bagliSatirlar), false);
  const grubu = new Map(satirlar.map((x) => [x.smartesId, x.grup]));
  const gruplar = new Map<string, typeof satirlar>();
  for (const x of satirlar) gruplar.set(x.grup, [...(gruplar.get(x.grup) ?? []), x]);
  return [...emirler].flatMap(([emirId, adimlar]) => {
    const bagli = bagliSatirlar(adimlar);
    const kume = [...new Set(bagli.map((id) => grubu.get(id)))].flatMap((g) => (g === undefined ? [] : gruplar.get(g) ?? []));
    return satirlarKapaliMi(bagli, kume) ? [emirId] : [];
  });
}

async function karar(db: Db, emirId: number): Promise<{ adimlar: AcikSmartesAdimi[]; karar: KapanisKarari }> {
  const adimlar = await acikSmartesAdimlari(db, emirId);
  const satirlar = await s.kapanisSatirlari(db, bagliSatirlar(adimlar), false);
  const bekleyen = [...(await s.yazilmamisKayitlar(db, satirlar.map((x) => x.grup))).values()];
  return {
    adimlar,
    karar: emirKapanisKarari({
      adimlar, satirlar, izVar: await uretimIziVarMi(db, emirId),
      bekleyenSayim: bekleyen.reduce((t, x) => t + x.sayim, 0), bekleyenHareket: bekleyen.reduce((t, x) => t + x.hareket, 0),
    }),
  };
}

async function gunluk(db: Db, sonuc: 'tamam' | 'hata', sayi: number | null, ileti: string, zaman: Date): Promise<void> {
  const metin = ileti.slice(0, 300);
  if (sonuc === 'hata' && await s.gunlukteVarMi(db, AKIS, metin, new Date(zaman.getTime() - GUNLUK_ARALIGI_MS))) return;
  await s.gunlukYaz(db, { akis: AKIS, yon: 'okuma', sonuc, sayi, ileti: metin }, zaman);
}

export interface KapanisSonucu { iptal: number; arsiv: number; reddedilen: number }

// 4677 (D1): iş emri durumu okuması bitince, sayım ve hareketler yazıldıktan sonra. Adaylar okumadan önce seçilmiştir; karar burada
// yeniden verilir. Kapanış düğmenin kullandığı iptal ve arşiv komutudur (rezerve, istek, plan, hazırlık etkileri aynı). Yapan kişi emri
// açan alım turundaki gibi ayna ayarını son değiştirendir. Her emir kendi işleminde: biri reddedilirse öteki kapanır.
export async function kapananEmirleriKapat(vt: Pick<Veritabani, 'tx'>, adaylar: readonly number[], zaman: Date): Promise<KapanisSonucu> {
  const sonuc: KapanisSonucu = { iptal: 0, arsiv: 0, reddedilen: 0 };
  const kapanacak = await vt.tx(async (db) => {
    const liste: { emirId: number; dayanak: readonly KapanisDayanagi[] }[] = [];
    for (const emirId of adaylar) {
      const k = (await karar(db, emirId)).karar;
      if (k.tur !== 'bekle') liste.push({ emirId, dayanak: k.dayanak });
    }
    const silinen = silindiyeDayananlar(liste);
    if (silinen.length <= SILINDI_KAPANIS_SINIRI) return liste;
    await gunluk(db, 'hata', null, cokSilinenIletisi(silinen.length), zaman);
    return liste.filter((x) => !silinen.includes(x));
  });
  if (kapanacak.length === 0) return sonuc;
  const kullanici = await vt.tx(async (db) => {
    const kisiId = (await ayarSonlari(db, [AYNA_AYARI]))[0]?.guncelleyenKisiId ?? null;
    const k = kisiId === null ? null : await kullaniciYukle(db, kisiId);
    if (k !== null && islemVarMi(k, ARSIV_YETKISI)) return k;
    await gunluk(db, 'hata', null, KAPANIS_KISISIZ, zaman);
    return null;
  });
  if (kullanici === null) return sonuc;
  for (const { emirId } of kapanacak.slice(0, KAPANIS_TUR_SINIRI)) {
    await vt.tx(async (db) => {
      const r = await kayitNoktasi(db, async (): Promise<'iptal' | 'arsiv' | null> => {
        const { adimlar, karar: k } = await karar(db, emirId);
        const ilk = adimlar[0];
        if (k.tur === 'bekle' || ilk === undefined) return null;
        // Açılış tabanı adımı başlatmadan sayım yazar; başlamamış emir iptal komutundan geçer, sayımı varsa komut arşive düşürür.
        if (adimlar.some((a) => a.durum !== 'bekliyor')) await emirArsiveAl(db, kullanici, emirId, ilk.surum);
        else await emirIptalEt(db, kullanici, emirId, ilk.surum);
        await denetimYaz(db, {
          kisiId: kullanici.id, yontem: 'POST', yol: DENETIM_YOLU, modul: 'smartes', yetki: ARSIV_YETKISI,
          parametre: { uretimEmriId: emirId, emirNo: ilk.emirNo }, govde: { kaynak: KAYNAK, sonuc: k.tur, dayanak: k.dayanak },
        });
        return k.tur;
      });
      if (!r.tamam) {
        sonuc.reddedilen++;
        await gunluk(db, 'hata', null, `SmartES'te kapanan emir CORE'da kapanmadı (emir ${String(emirId)}): ${r.hata.message}`, zaman);
      } else if (r.deger !== null) {
        sonuc[r.deger]++;
      }
    });
  }
  if (sonuc.iptal + sonuc.arsiv > 0) {
    await vt.tx((db) => gunluk(db, 'tamam', sonuc.iptal + sonuc.arsiv, `SmartES'te kapanan emirler CORE'da kapandı: ${String(sonuc.iptal)} iptal, ${String(sonuc.arsiv)} arşiv.`, zaman));
  }
  return sonuc;
}
