import { setImmediate as siraBirak, setTimeout as bekle } from 'node:timers/promises';
import { vtHataIzi, type Db, type Veritabani } from '#cekirdek/db.ts';
import type { Gunluk } from '#cekirdek/gunluk.ts';
import { isBekliyor, type IsBekliyor } from '#cekirdek/zamanlayici.ts';
import {
  PARCA_SAHIBI_KAPANISLARI, PARCA_SAHIBI_SINIFLARI, type ParcaSahibiFarki, type ParcaSahibiHatasi, type ParcaSahibiKapanisi, type ParcaSahibiKarsilastirmasi, type ParcaSahibiSinifi,
} from '#paylasilan/sozlesme/stok.ts';
import { sistemAyariOku, type AyarDegistiOlayi } from '../ayarlar/disari.ts';
import { malzemeOzetleri } from '../malzemeler/disari.ts';
import { emirNolari } from '../uretim-emirleri/disari.ts';
import { GECE_IS_KARSILASTIRMA_SAATI, IS_STOK_LISTE_SINIRI } from './gece-karsilastirma.ts';
import { binde, bindenMetin } from './kurallar.ts';
import { payKiyasla, type PayFarki } from './pay-acilis-kurallar.ts';
import { payAilesi } from './servis/pay.ts';
import { ekrandakiPaylar, malzemeyiAc } from './servis/pay-acilis.ts';
import * as sorgular from './sorgular.ts';
import * as paySorgulari from './sorgular/pay/sorgular.ts';

const AYAR = 'stok.parca-sahibi';
// Açılış dört tabloyu kısa süre kilitler: atölyenin çalışmadığı saatlerde yapılır.
export const PAY_ACILIS_SAATLERI = { ilk: GECE_IS_KARSILASTIRMA_SAATI, son: 6 } as const;
export const PAY_ACILIS_DENEMESI = 20;
const DENEME_ARASI_MS = 3_000;

const ayarAcikMi = async (db: Db): Promise<boolean> => (await sistemAyariOku(db, AYAR)) !== 'kapali';
// Kaydın açık olduğunu tutan satır ayarı izler. "Sıfırdan başla" satırı siler, iş bir sonraki turda yeniden kurar.
async function durumuAyaraUydur(db: Db): Promise<boolean> {
  const acik = await ayarAcikMi(db);
  if (acik !== (await paySorgulari.payKaydiAcikMi(db))) await paySorgulari.payDurumunuYaz(db, acik);
  return acik;
}
export const parcaSahibiAyariDegisti = async (db: Db, olay: AyarDegistiOlayi): Promise<void> => { if (olay.anahtar === AYAR) await durumuAyaraUydur(db); };

interface GeceSonucu extends Omit<ParcaSahibiKarsilastirmasi, 'zaman' | 'guncel'> { gun: string; zaman: string }
let sonuc: GeceSonucu | null = null;
let denemeler: { gun: string; sayilar: Map<number, number> } = { gun: '', sayilar: new Map() };

// Yeniden açılan malzemede fark sıfırlanır; bu yüzden önce karşılaştırılır, sonra açılır. Karşılaştırma tek anlık görüntüden, salt okunurdur.
export async function parcaSahibiIsi(vt: Pick<Veritabani, 'tx' | 'okumaTx'>, gunluk?: Gunluk, saatler: { ilk: number; son: number } = PAY_ACILIS_SAATLERI, aralikMs = DENEME_ARASI_MS): Promise<IsBekliyor | undefined> {
  if (!(await vt.tx(durumuAyaraUydur))) { sonuc = null; return isBekliyor('Parça sahibi kaydı ayarı kapalı'); }
  const onceki = sonuc;
  const okunan = await vt.okumaTx(async (db) => {
    const { gun, zaman } = await sorgular.geceGunu(db, saatler.ilk);
    if (onceki?.gun === gun) return { yeni: onceki, hatalilar: [] };
    return { yeni: { gun, zaman, ...await karsilastir(db) }, hatalilar: await paySorgulari.hataylaKapananlar(db, await paySorgulari.acilacakMalzemeler(db)) };
  });
  sonuc = okunan.yeni;
  if (sonuc !== onceki) sonucuGunlugeYaz(sonuc, okunan.hatalilar, gunluk);
  const { saat, gun } = await vt.okumaTx(async (db) => ({ saat: await paySorgulari.atolyeSaati(db), gun: (await sorgular.geceGunu(db, saatler.ilk)).gun }));
  if (saat >= saatler.ilk && saat < saatler.son) {
    await kapalilariAc(vt, gun, aralikMs, gunluk);
    sonuc = { ...sonuc, acilamayan: (await vt.okumaTx(paySorgulari.acilacakMalzemeler)).length };
  }
  return undefined;
}

// Ekrandaki sonuç bellektedir, ertesi gece yenisiyle değişir; her gecenin sayıları günlükte kalır. Ad ve parça numarası yazılmaz.
function sonucuGunlugeYaz(s: GeceSonucu, hatalilar: readonly { malzemeId: number; ayrinti: string | null }[], gunluk?: Gunluk): void {
  const dok = (l: Readonly<Record<string, number>>): string => Object.entries(l).map(([ad, n]) => `${ad} ${String(n)}`).join(', ');
  gunluk?.uyar(`Parça sahibi karşılaştırması ${s.gun}: ${String(s.bakilan)} satır, ${String(s.ayni)} aynı; ${dok(s.siniflar)}; hata ${String(s.hataSayisi)}; kapalı: ${dok(s.kapali)}`);
  for (const h of s.hatalar) gunluk?.uyar(`Parça sahibi kaydı tutmuyor (malzeme ${String(h.malzemeId)}): ${h.neden}`);
  for (const h of hatalilar) gunluk?.uyar(`Parça sahibi kaydı hatayla kapandı (malzeme ${String(h.malzemeId)}): ${h.ayrinti ?? 'nedeni yazılmamış'}`);
}
async function karsilastir(db: Db): Promise<Omit<GeceSonucu, 'gun' | 'zaman'>> {
  const siniflar = Object.fromEntries(PARCA_SAHIBI_SINIFLARI.map((s) => [s, 0])) as Record<ParcaSahibiSinifi, number>;
  const kapali = Object.fromEntries(PARCA_SAHIBI_KAPANISLARI.map((s) => [s, 0])) as Record<ParcaSahibiKapanisi, number>;
  let bakilan = 0, ayni = 0;
  const farklar: { malzemeId: number; fark: PayFarki }[] = [], hatalar: { malzemeId: number; neden: ParcaSahibiHatasi }[] = await paySorgulari.payTutarsizliklari(db);
  const payli = await paySorgulari.payliIsler(db), emirler = await emirNolari(db, payli.map((p) => p.emirId));
  hatalar.push(...[...new Set(payli.filter((p) => !emirler.has(p.emirId)).map((p) => p.malzemeId))].map((malzemeId) => ({ malzemeId, neden: 'issiz' as const })));
  for (const malzemeId of await paySorgulari.acikMalzemeler(db)) {
    try {
      const ekran = await ekrandakiPaylar(db, malzemeId);
      const kayit = (await paySorgulari.malzemeninButunPaylari(db, malzemeId)).map((p) => ({ ...p, miktar: binde(p.miktar) }));
      const k = payKiyasla(ekran, kayit, await payAilesi(db, [...ekran, ...kayit].map((p) => p.emirId)));
      bakilan += k.satir;
      ayni += k.ayni;
      for (const fark of k.farklar) { siniflar[fark.sinif] += fark.satirlar.length; farklar.push({ malzemeId, fark }); }
    } catch (hata) {
      // Sorgu hatası okuma işlemini düşürür, sonrası hesaplanamaz; tur hata verir, eski sonuç kalır. Hesap hatası yalnız bu malzemenindir.
      if (vtHataIzi(hata) !== null) throw hata;
      hatalar.push({ malzemeId, neden: 'hesap' });
    }
    await siraBirak();
  }
  for (const k of await paySorgulari.sonKapanislar(db, await paySorgulari.acilacakMalzemeler(db))) kapali[(k.neden ?? 'acilmadi') as ParcaSahibiKapanisi] += k.sayi;
  const satirlar = await farkSatirlari(db, farklar.sort((a, b) => PARCA_SAHIBI_SINIFLARI.indexOf(a.fark.sinif) - PARCA_SAHIBI_SINIFLARI.indexOf(b.fark.sinif)));
  const kartlar = await malzemeOzetleri(db, [...new Set(hatalar.map((h) => h.malzemeId))]);
  return {
    bakilan, ayni, siniflar, kapali, acilamayan: null, farkSayisi: satirlar.length, farklar: satirlar.slice(0, IS_STOK_LISTE_SINIRI), hataSayisi: hatalar.length,
    hatalar: hatalar.slice(0, IS_STOK_LISTE_SINIRI).map((h) => ({ ...h, malzemeKod: kartlar.get(h.malzemeId)?.kod ?? null, malzemeAd: kartlar.get(h.malzemeId)?.ad ?? null })),
  };
}
async function farkSatirlari(db: Db, farklar: readonly { malzemeId: number; fark: PayFarki }[]): Promise<ParcaSahibiFarki[]> {
  const satirlar = farklar.flatMap(({ malzemeId, fark }) => fark.satirlar.flatMap((s) => {
    const [ekran, kayit] = [s.ekran, s.kayit].map((l) => new Map(l.map((x) => [x.emirId, x.miktar]))) as [Map<number | null, bigint>, Map<number | null, bigint>];
    return [...new Set([...ekran.keys(), ...kayit.keys()])].filter((e) => (ekran.get(e) ?? 0n) !== (kayit.get(e) ?? 0n))
      .map((emirId) => ({ sinif: fark.sinif, malzemeId, konumId: s.konumId, partiId: s.partiId, statuId: s.statuId, emirId, ekranda: bindenMetin(ekran.get(emirId) ?? 0n), kayitta: bindenMetin(kayit.get(emirId) ?? 0n) }));
  }));
  const kartlar = await malzemeOzetleri(db, [...new Set(satirlar.map((s) => s.malzemeId))]);
  const nolar = await emirNolari(db, satirlar.flatMap((s) => (s.emirId === null ? [] : [s.emirId])));
  const { konum, lot } = await paySorgulari.payYerAdlari(db, satirlar.map((s) => s.konumId), satirlar.flatMap((s) => (s.partiId === null ? [] : [s.partiId])));
  return satirlar.map((s) => {
    const kart = kartlar.get(s.malzemeId);
    return {
      ...s, malzemeKod: kart?.kod ?? null, malzemeAd: kart?.ad ?? null, birim: kart?.birim ?? null, konumKod: konum.get(s.konumId) ?? null,
      lotNo: s.partiId === null ? null : lot.get(s.partiId) ?? null, emirNo: s.emirId === null ? null : nolar.get(s.emirId) ?? null,
    };
  });
}
// Her malzeme kendi kısa işleminde açılır. Kilit beklenmez: alınamazsa o malzeme birkaç saniye sonra yeniden denenir, gece dolunca ertesi geceye kalır.
async function kapalilariAc(vt: Pick<Veritabani, 'tx' | 'okumaTx'>, gun: string, aralikMs: number, gunluk?: Gunluk): Promise<void> {
  if (denemeler.gun !== gun) denemeler = { gun, sayilar: new Map() };
  const { sayilar } = denemeler;
  const kalanlar = async (): Promise<number[]> => (await vt.okumaTx(paySorgulari.acilacakMalzemeler)).filter((m) => (sayilar.get(m) ?? 0) < PAY_ACILIS_DENEMESI);
  for (let l = await kalanlar(); l.length > 0; l = await kalanlar()) {
    for (const m of l) {
      sayilar.set(m, (sayilar.get(m) ?? 0) + 1);
      try {
        await vt.tx((db) => malzemeyiAc(db, m));
      } catch (hata) {
        if (['55P03', '40P01', '57014'].includes(vtHataIzi(hata)?.code ?? '')) continue;
        // Açılamayan malzemenin kaydı yoktur, stoku ve ekranı değişmez; ötekiler açılmaya devam eder.
        sayilar.set(m, PAY_ACILIS_DENEMESI);
        gunluk?.hata(`Parça sahibi kaydı açılamadı (malzeme ${String(m)})`, hata);
      }
    }
    if ((await kalanlar()).length > 0) await bekle(aralikMs, undefined, { ref: false });
  }
}

// Ayar her istekte okunur: kapatılınca bellekteki eski sonuç da gösterilmez.
export async function parcaSahibiKarsilastirmasi(db: Db, saat = GECE_IS_KARSILASTIRMA_SAATI): Promise<ParcaSahibiKarsilastirmasi | null> {
  if (!(await ayarAcikMi(db))) return null;
  if (sonuc === null) {
    return {
      zaman: null, guncel: false, bakilan: 0, ayni: 0, siniflar: Object.fromEntries(PARCA_SAHIBI_SINIFLARI.map((s) => [s, 0])) as Record<ParcaSahibiSinifi, number>,
      kapali: Object.fromEntries(PARCA_SAHIBI_KAPANISLARI.map((s) => [s, 0])) as Record<ParcaSahibiKapanisi, number>, acilamayan: null, farkSayisi: 0, farklar: [], hatalar: [], hataSayisi: 0,
    };
  }
  const { gun, ...s } = sonuc;
  return { ...s, guncel: gun === (await sorgular.geceGunu(db, saat)).gun };
}
