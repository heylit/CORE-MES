import type { CikisNedeni, DevreyeFisiTuru, HareketTuru, KonumTuru, MalzemeFisiTuru } from '#paylasilan/sozlesme/stok.ts';
import { malzemeFisiNo } from './kurallar.ts';

// 4760: devreye alma önizlemesinin saf hesapları. Miktarlar binde.

// Önünde bekleyen parçanın farkı. gereken: geçmiş adedin işaretli plan miktarı (artı: önünde kalmalı, eksi: tüketilmiş); yazilmis: daha
// önce yazılmış devir; elle: emrin partisine elle çevrilmiş. Elle yazım yalnız eksiği kapatır, tek başına fazla doğurmaz (4679).
export function onFarki(g: { gereken: bigint; yazilmis: bigint; elle: bigint }): { yon: 'eksik' | 'fazla'; miktar: bigint; elleKapatan: bigint } | null {
  const f = g.gereken - g.yazilmis;
  if (f === 0n) return null;
  if (f < 0n) return { yon: 'fazla', miktar: -f, elleKapatan: 0n };
  const elle = g.elle <= 0n ? 0n : g.elle < f ? g.elle : f;
  return f === elle ? null : { yon: 'eksik', miktar: f - elle, elleKapatan: elle };
}

// Miktarın parça karşılığı, aynı planın oranıyla (adet parça planMiktari eder); en yakın tam parça.
export function miktarinAdedi(miktar: bigint, adet: number, planMiktari: bigint): number {
  if (planMiktari <= 0n) return 0;
  const p = (miktar < 0n ? -miktar : miktar) * BigInt(adet) * 2n + planMiktari;
  const n = Number(p / (planMiktari * 2n));
  return miktar < 0n ? -n : n;
}

// Adaylardan sırayla en çok istenen kadar; tavan: emrin kullanabileceği üst sınır (başka emre ayrılan dışarıda).
// bizden (5459): işin müşterisinin partisi olmayan satırlardan alınabilecek.
export interface KaynakAdayi { konumId: number; partiId: number | null; serbest: bigint; musterinin?: true }
export function kaynaktanSec<T extends KaynakAdayi>(adaylar: readonly T[], istenen: bigint, tavan: bigint, bizden: bigint = tavan): { secilen: (T & { alinan: bigint })[]; eksik: bigint } {
  let kalan = istenen < tavan ? istenen : tavan;
  let bizim = bizden;
  const secilen: (T & { alinan: bigint })[] = [];
  for (const a of adaylar) {
    if (kalan <= 0n) break;
    const sinir = a.musterinin === true || kalan < bizim ? kalan : bizim;
    const alinan = a.serbest < sinir ? a.serbest : sinir;
    if (alinan <= 0n) continue;
    secilen.push({ ...a, alinan });
    kalan -= alinan;
    if (a.musterinin !== true) bizim -= alinan;
  }
  const toplam = secilen.reduce((t, x) => t + x.alinan, 0n);
  return { secilen, eksik: istenen > toplam ? istenen - toplam : 0n };
}

// 5037: bağı kopan iş önce her satırdaki kendi payını, sonra sahipsiz kalanı alır; başka açık işin payı en sondadır. Aynı sırada adayların sırası
// korunur. Satır başına tek çıkış yazılır.
export function kendiPayindanSec<T extends KaynakAdayi & { kendi: bigint; sahipsiz: bigint }>(adaylar: readonly T[], istenen: bigint): { secilen: (T & { alinan: bigint })[]; eksik: bigint } {
  const alinanlar = adaylar.map(() => 0n);
  let kalan = istenen;
  for (const sinir of [(a: T) => a.kendi, (a: T) => a.kendi + a.sahipsiz, (a: T) => a.serbest]) {
    adaylar.forEach((a, i) => {
      const ust = sinir(a) < a.serbest ? sinir(a) : a.serbest;
      const bos = ust - alinanlar[i]!;
      const alinan = bos < kalan ? bos : kalan;
      if (alinan <= 0n) return;
      alinanlar[i]! += alinan;
      kalan -= alinan;
    });
  }
  return { secilen: adaylar.flatMap((a, i) => (alinanlar[i]! > 0n ? [{ ...a, alinan: alinanlar[i]! }] : [])), eksik: kalan };
}

// Bitmiş parça bu yerlere girmez: karar bekleyen, hurdaya ayrılan, firmada ya da yolda olan parça depoda kullanılır görünmesin.
export const BITMIS_KONUMU_OLMAYAN: readonly KonumTuru[] = ['karantina', 'hurda', 'yolda', 'fason', 'kabul', 'kisi', 'bileme_bekler', 'bilemede'];
export const BITMIS_KONUMU_OLMAZ = 'Bitmiş parça bu konuma girmez; raf, depo alanı ya da istasyon seçin.';

// Geri almayı durduran nedenler: kişi neyi geri alması gerektiğini iletiden okur.
const CIKIS_ADI: Record<CikisNedeni, string> = { uretime_sarf: 'üretime sarf', sevk: 'sevk', fire: 'fire', numune: 'numune', diger: 'çıkış', tedarikci_iade: 'tedarikçiye iade', musteriye_iade: 'müşteriye geri gönderme' };
const HAREKET_ADI: Record<HareketTuru, string> = { giris: 'giriş', cikis: 'çıkış', transfer: 'taşıma ya da statü değişimi', sayim_fazla: 'sayım fazlası', sayim_eksik: 'sayım eksiği', geri_alma: 'geri alma' };
const AN = new Intl.DateTimeFormat('tr-TR', { timeZone: 'Europe/Istanbul', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const birimli = (miktar: string, birim: string | null): string => `${String(Number(miktar)).replace('.', ',')}${birim === null ? '' : ` ${birim}`}`;
interface EngelSatiri { malzeme: string; birim: string | null; miktar: string }
export interface SonCikisBilgisi { tur: HareketTuru; cikisNedeni: CikisNedeni | null; zaman: string; miktar: string; aciklama: string | null; fisId: number | null; fisTuru: MalzemeFisiTuru | DevreyeFisiTuru | null }
export function yerindeDegilEngeli(g: EngelSatiri & { konum: string; kalan: string; cikis: SonCikisBilgisi | null }): string {
  const bas = `${g.konum}: devreye almanın girdiği ${birimli(g.miktar, g.birim)} ${g.malzeme} yerinde değil (kalan ${birimli(g.kalan, g.birim)}).`;
  if (g.cikis === null) return `${bas} Parça yoldaki bir teslime ayrılmış; önce teslimi tamamlayın ya da iptal edin.`;
  const c = g.cikis;
  const ad = c.cikisNedeni === null ? HAREKET_ADI[c.tur] : CIKIS_ADI[c.cikisNedeni];
  const fis = c.fisId === null || c.fisTuru === null ? [] : [malzemeFisiNo({ id: c.fisId, tur: c.fisTuru })];
  return `${bas} Son hareket: ${[ad, ...fis, birimli(c.miktar, g.birim), AN.format(new Date(c.zaman)), ...(c.aciklama === null ? [] : [c.aciklama])].join(' · ')}. Önce onu geri alın.`;
}
export const ayrilmisEngeli = (g: EngelSatiri & { ayrilmamis: string }): string =>
  `Devreye almanın girdiği ${birimli(g.miktar, g.birim)} ${g.malzeme} emre ayrılmış; ayrılmamış ${birimli(g.ayrilmamis, g.birim)} var. Önce ayrılanı Stok Merkezi'nde kaldırın.`;
