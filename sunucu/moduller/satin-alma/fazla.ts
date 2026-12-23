import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import { olcekle } from '#paylasilan/ondalik.ts';
import { FAZLA_BASAMAGI, type FazlaOzeti } from '#paylasilan/sozlesme/fazla.ts';
import { kisiAdlari } from '../kisiler/disari.ts';
import { malzemeOzetleri } from '../malzemeler/disari.ts';
import { fasonFazlaKayitlari, fasonFazlalariKabulEt, type FasonFazlaKaydi } from '../uretim-emirleri/disari.ts';
import { FAZLA_DEGISTI, FAZLA_YOK, fazlaDurumu, fazlaHesabi, fazlaKabuluGecerliMi } from './fazla-kurallar.ts';
import * as sorgular from './sorgular.ts';

// 4827: istenenden fazla gelen (ya da fason dönüşünde fazlası bildirilen) sipariş satırı. Yetki denetlemez; siparişin no'sunu ve
// tedarikçisini gösteren çağıran kendi okuma yetkisini denetler.
export interface SiparisFazlasi {
  siparisSatirId: number; siparisNo: string; tedarikciAdi: string; kalemAdi: string; ozet: FazlaOzeti;
  // Teslim fazlası kabul edilmemiş mi (bildirim ayrı kabul edilir).
  fazlaAcik: boolean;
  teslimler: sorgular.YasayanTeslim[]; bildirimler: FasonFazlaKaydi[];
}
const sade = (x: string): string => (x.includes('.') ? x.replace(/0+$/, '').replace(/\.$/, '') : x);

export async function siparisFazlalari(db: Db, siparisSatirIdler: readonly number[] | null): Promise<Map<number, SiparisFazlasi>> {
  if (siparisSatirIdler?.length === 0) return new Map();
  const bildirimler = await fasonFazlaKayitlari(db);
  const siparisi = new Map(bildirimler.length === 0 ? [] : (await sorgular.malKabulSiparisleri(db, bildirimler.map((b) => b.malKabulSatirId))).map((x) => [x.malKabulSatirId, x.siparisSatirId]));
  const adaylar = await sorgular.fazlaAdaylari(db, siparisSatirIdler, [...new Set(siparisi.values())]);
  if (adaylar.length === 0) return new Map();
  const idler = adaylar.map((a) => a.siparisSatirId);
  const teslimler = await sorgular.yasayanTeslimler(db, idler);
  const kabuller = new Map((await sorgular.fazlaKabulleri(db, idler)).map((k) => [k.siparisSatirId, k]));
  const kartlar = await malzemeOzetleri(db, [...new Set(adaylar.flatMap((a) => (a.islenenMalzemeNo === null ? [] : [a.islenenMalzemeNo])))]);
  const satirlar = adaylar.flatMap((a) => {
    const t = teslimler.filter((x) => x.siparisSatirId === a.siparisSatirId);
    const b = bildirimler.filter((x) => siparisi.get(x.malKabulSatirId) === a.siparisSatirId);
    const h = fazlaHesabi({ miktar: a.miktar, birim: a.birim, islenenBirimi: a.islenenMalzemeNo === null ? null : kartlar.get(a.islenenMalzemeNo)?.birim ?? null }, t);
    if (h.fazla === null && !h.karsilastirilamadi && b.length === 0) return [];
    const kabul = kabuller.get(a.siparisSatirId);
    const gecerli = h.fazla !== null && kabul !== undefined && fazlaKabuluGecerliMi(kabul, { miktar: a.miktar, fazla: h.fazla }) ? kabul : null;
    // Gösterilen kabul en sonuncusudur: teslim fazlasınınki ya da bildirimlerden birininki.
    const sonKabul = [...(gecerli === null ? [] : [gecerli]), ...b.flatMap((x) => (x.kabulKisiId === null ? [] : [{ kisiId: x.kabulKisiId, zaman: x.kabulZamani!, aciklama: x.kabulAciklamasi }]))]
      .sort((x, y) => Date.parse(y.zaman) - Date.parse(x.zaman))[0] ?? null;
    return [{ a, t, b, h, gecerli, sonKabul }];
  });
  const adlar = await kisiAdlari(db, [...new Set(satirlar.flatMap((s) => (s.sonKabul === null ? [] : [s.sonKabul.kisiId])))]);
  return new Map(satirlar.map(({ a, t, b, h, gecerli, sonKabul }) => {
    const durum = fazlaDurumu({ fazla: h.fazla, fazlaKabul: gecerli !== null, karsilastirilamadi: h.karsilastirilamadi, acikBildirim: b.some((x) => x.kabulKisiId === null) });
    return [a.siparisSatirId, {
      siparisSatirId: a.siparisSatirId, siparisNo: a.siparisNo, tedarikciAdi: a.tedarikciAdi, kalemAdi: a.kalemAdi, fazlaAcik: h.fazla !== null && gecerli === null, teslimler: t, bildirimler: b,
      ozet: {
        istenen: sade(a.miktar), gerceklesen: h.gerceklesen === null ? null : sade(h.gerceklesen), birim: a.birim, fazla: h.fazla, bildirilen: b.reduce((n, x) => n + x.fazlaAdet, 0), durum,
        kabul: durum !== 'kabul' || sonKabul === null ? null : { kisiAd: adlar.get(sonKabul.kisiId) ?? null, zaman: sonKabul.zaman, aciklama: sonKabul.aciklama },
      },
    }];
  }));
}

const ayniMiktar = (a: string | null, b: string | null): boolean => (a === null || b === null ? a === b : olcekle(a, FAZLA_BASAMAGI) === olcekle(b, FAZLA_BASAMAGI));
export const ayniBildirimler = (a: readonly number[], b: readonly number[]): boolean => a.length === b.length && a.every((x) => b.includes(x));

// "Fazla doğru": kişi gördüğü sayıyı kabul eder. Satırın talebi teslimle aynı kilitle tutulur; arada gelen mal görülmeden kabul edilmez.
export async function siparisFazlasiniKabulEt(db: Db, kisiId: number, g: { siparisSatirId: number; fazla: string | null; bildirimIdler: readonly number[]; aciklama: string | null }): Promise<void> {
  await sorgular.teslimHedefiKilitle(db, g.siparisSatirId);
  const f = (await siparisFazlalari(db, [g.siparisSatirId])).get(g.siparisSatirId);
  if (f === undefined || f.ozet.durum !== 'acik') throw cakisma(FAZLA_YOK);
  const acikBildirimler = f.bildirimler.flatMap((b) => (b.kabulKisiId === null ? [b.id] : []));
  if (!ayniMiktar(f.ozet.fazla, g.fazla) || !ayniBildirimler(acikBildirimler, g.bildirimIdler)) throw cakisma(FAZLA_DEGISTI);
  if (f.fazlaAcik) await sorgular.fazlaKabuluEkle(db, { siparisSatirId: g.siparisSatirId, fazla: f.ozet.fazla!, kaynak: 'sonradan', aciklama: g.aciklama, kisiId });
  if (acikBildirimler.length > 0 && (await fasonFazlalariKabulEt(db, { bildirimIdler: acikBildirimler, aciklama: g.aciklama, kisiId })) !== acikBildirimler.length) throw cakisma(FAZLA_DEGISTI);
}

// Mal kabul kaydedilirken verilen onay (4820) aynı işlemde kabul kaydı olur ki kişiye ikinci kez sorulmasın. Yalnız teslim fazlası: fason
// bildirimi onaylanmış fazla değil, bildirilen farktır, açık kalır.
export async function onaylananFazlalariYaz(db: Db, kisiId: number, siparisSatirIdler: readonly number[]): Promise<void> {
  for (const f of (await siparisFazlalari(db, siparisSatirIdler)).values()) {
    if (f.fazlaAcik) await sorgular.fazlaKabuluEkle(db, { siparisSatirId: f.siparisSatirId, fazla: f.ozet.fazla!, kaynak: 'kabul-onayi', aciklama: null, kisiId });
  }
}
