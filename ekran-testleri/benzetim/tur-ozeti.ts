import { existsSync } from 'node:fs';
import { yazmaUcuMu } from './harita-uclari.ts';
import type { HaritaUcu } from './harita-uclari.ts';
import { LOTLU_KOSU, kopmaSatiri, lotSayilari } from './lot-akisi.ts';
import type { LotSayisi } from './lot-akisi.ts';
import { denenenUclar, kapsamaHesapla } from './kapsama.ts';
import type { AdimSatiri, KosuOzeti } from './sozlesme.ts';

// Turun makinece okunan tek satırlık sonucu. GitHub'ın koşu açıklaması olarak basılır, panoyu yazan araç oradan okur; biçim değişirse `s` artar.
const BICIM = 1;
// GitHub daha uzun açıklamayı keser, yarım kalan JSON okunmaz.
const ILETI_SINIRI = 4000;
const SATIR_SINIRI = 25;
const ANAHTAR_SINIRI = 120;

export const TIPLER = ['dustu', 'eskimis', 'bilinen', 'denenmedi'] as const;
type Tip = (typeof TIPLER)[number];
type SenaryoSonucu = Tip | 'gecti';
export interface OzetSatiri { anahtar: string; tip: Tip; kart: number | null; adet: number }

const KOD = /^[ÖZLY]\d+/;
const YERLESIM_KODU = 'Y15';
const dosyaAdi = (kod: string): string => kod.replace('Ö', 'O').toLowerCase();

// Lotlu koşu kendi adıyla sayılır: ayarın kapalı olduğu aynı turun geceleriyle karışmaz.
export function turAdi(o: Pick<KosuOzeti, 'kosuId' | 'senaryolar'>): string {
  return o.kosuId.startsWith(LOTLU_KOSU) ? `${ayarsizAd({ ...o, kosuId: o.kosuId.slice(LOTLU_KOSU.length) })}-lot` : ayarsizAd(o);
}

const KLASORLER = ['tiklama', 'tiklama-lot'];
// Koşu adı türü söyler; tıklayan turlar aynı adla yazdığından hangisi olduğu senaryonun durduğu klasörden bulunur.
function ayarsizAd(o: Pick<KosuOzeti, 'kosuId' | 'senaryolar'>): string {
  if (o.kosuId.endsWith('-zorlama-sinav')) return 'zorlama-sinavi';
  if (o.kosuId.endsWith('-zorlama-lot')) return 'zorlama-lot';
  if (o.kosuId.includes('-zorlama-')) return 'zorlama';
  if (o.kosuId.startsWith('telefon-')) return 'telefon';
  if (o.kosuId.endsWith('-plan-esitligi')) return 'plan-esitligi';
  // Gösterimler tıklayan operatörle aynı işte koşar.
  if (o.kosuId.startsWith('gosterim-')) return 'tiklama';
  if (!o.kosuId.startsWith('tiklama-')) return 'robot';
  const kodlar = o.senaryolar.map((s) => KOD.exec(s)?.[0] ?? '');
  if (kodlar.length > 0 && kodlar.every((k) => k === YERLESIM_KODU)) return 'yerlesim';
  return kodlar.every((k) => KLASORLER.some((d) => existsSync(new URL(`./${d}/senaryolar/${dosyaAdi(k)}.ts`, import.meta.url)))) ? 'tiklama' : 'hata-yapan-insan';
}

const BILINEN = /^bilinen hata, kart (\d+)/;
const tipi = (a: AdimSatiri): Tip => (BILINEN.test(a.ileti ?? '') ? 'bilinen' : a.sonuc === 'dustu' ? 'dustu' : a.ileti?.startsWith('senaryo eskimiş') === true ? 'eskimis' : 'denenmedi');

// Aynı sorun her koşuda aynı adı taşır. Rastgele turda dizi adı ile sayılar her gece değişir, kural (K), ekili hata (B) ve yer kalır;
// yazılı senaryoda küçük sayı senaryonun parçasıdır, yalnız kayıt numarası ve saat atılır.
function anahtar(a: AdimSatiri, rastgele: boolean): string {
  const adim = rastgele
    ? a.adim.replace(/^(?:\S+ )?tohum \d+(?:: )?| \(tohum \d+\)/, '').replace(/\b[KB]\d+\b|\d+(?:[.,]\d+)*/g, (x) => (/^\d/.test(x) ? '#' : x))
    : a.adim.replace(/\d{1,2}:\d{2}(?::\d{2})?|\b[A-Z]{2,}-BNZ-\S+|\d{4,}/g, '#');
  return (adim === '' ? a.senaryo : `${a.senaryo} / ${adim}`).replace(/\s+/g, ' ').trim().slice(0, ANAHTAR_SINIRI);
}

const satirSirasi = (x: OzetSatiri, y: OzetSatiri): number => TIPLER.indexOf(x.tip) - TIPLER.indexOf(y.tip) || y.adet - x.adet || x.anahtar.localeCompare(y.anahtar);
const kotuluk = (s: SenaryoSonucu): number => (s === 'gecti' ? TIPLER.length : TIPLER.indexOf(s));

export interface TurOzeti {
  s: typeof BICIM; tur: string; surum: string | null; karar: string; sayac: Record<string, number>; satirlar: OzetSatiri[]; fazla: number;
  senaryolar: Record<string, SenaryoSonucu> | null;
  // Ekili hata sınavı: yakalanan ve ekilen.
  sinav: [number, number] | null;
  // Üretim lotuyla yürüyen iş ve dizi, sayılanların içinde. Yalnız lotlu turda vardır; ayardan değil kayıttan okunur.
  lot?: { is: LotSayisi | null; dizi: LotSayisi | null };
  // Lotun kaç yerde kaybolduğu (5522); yalnız lotlu turda.
  kopma?: Record<string, number>;
}

export function turOzeti(o: KosuOzeti, adimlar: readonly AdimSatiri[], karar: string, bosKural: (a: AdimSatiri) => boolean = () => false): TurOzeti {
  const tur = turAdi(o);
  const kirmizi = adimlar.filter((a) => (a.sonuc === 'dustu' || a.sonuc === 'denenmedi') && !bosKural(a));
  const satirlar = new Map<string, OzetSatiri>();
  for (const a of kirmizi) {
    const [tip, ad] = [tipi(a), anahtar(a, tur.startsWith('zorlama') || tur === 'plan-esitligi')];
    const kart = BILINEN.exec(a.ileti ?? '')?.[1];
    const no = `${tip} ${kart ?? ''} ${ad}`;
    const x = satirlar.get(no) ?? { anahtar: ad, tip, kart: kart === undefined ? null : Number(kart), adet: 0 };
    x.adet += 1;
    satirlar.set(no, x);
  }
  const senaryolar: Record<string, SenaryoSonucu> = {};
  for (const a of adimlar) {
    const senaryoKodu = KOD.exec(a.senaryo)?.[0];
    // Kısa turun senaryosu lotla ayrıca koşar; biri ötekinin sonucunu örtmesin.
    const kod = senaryoKodu === undefined || !tur.endsWith('-lot') || senaryoKodu.startsWith('L') ? senaryoKodu : `${senaryoKodu}-lot`;
    const sonuc = a.sonuc === 'dustu' || a.sonuc === 'denenmedi' ? tipi(a) : 'gecti';
    if (kod !== undefined && kotuluk(sonuc) < kotuluk(senaryolar[kod] ?? 'gecti') + (senaryolar[kod] === undefined ? 1 : 0)) senaryolar[kod] = sonuc;
  }
  // Denenmeyen ekili hata (süre doldu, yeri değişmiş) puana girmez; kendi satırında görünür.
  const ekili = adimlar.filter((a) => a.senaryo === 'sinav' && /^B\d+ /.test(a.adim) && a.sonuc !== 'denenmedi');
  const hepsi = [...satirlar.values()].sort(satirSirasi);
  const { 'ara-sira': araSira, ...sayac } = o.sayac;
  const lot = lotSayilari(adimlar);
  const kopma = kopmaSatiri(adimlar);
  return {
    s: BICIM, tur, surum: o.taban, karar, sayac: { ...sayac, araSira }, satirlar: hepsi.slice(0, SATIR_SINIRI), fazla: Math.max(0, hepsi.length - SATIR_SINIRI),
    senaryolar: Object.keys(senaryolar).length === 0 ? null : senaryolar, sinav: ekili.length === 0 ? null : [ekili.filter((a) => a.sonuc === 'gecti').length, ekili.length],
    ...(lot === null ? {} : { lot }), ...(kopma === null ? {} : { kopma: kopma.sayilar }),
  };
}

// Pano iş başına tek özet okur: aynı turun kayıtları birleşir, en kötü karar kalır.
const KARARLAR = ['tamamlanmadi', 'kaldi', 'denenmedi', 'gecti'];
export function ozetleriBirlestir(l: readonly TurOzeti[]): TurOzeti[] {
  const turlar = new Map<string, TurOzeti>();
  for (const o of l) {
    const x = turlar.get(o.tur);
    turlar.set(o.tur, x === undefined ? o : {
      ...x, karar: KARARLAR.find((k) => k === x.karar || k === o.karar) ?? x.karar, satirlar: [...x.satirlar, ...o.satirlar].sort(satirSirasi), fazla: x.fazla + o.fazla,
      sayac: Object.fromEntries(Object.entries(x.sayac).map(([ad, n]) => [ad, n + (o.sayac[ad] ?? 0)])),
      senaryolar: x.senaryolar === null && o.senaryolar === null ? null : { ...x.senaryolar, ...o.senaryolar }, sinav: x.sinav ?? o.sinav,
    });
  }
  return [...turlar.values()];
}

export interface TurKapsami { s: typeof BICIM; tur: string; surum: string | null; yazma: [number, number]; okuma: [number, number]; moduller: Record<string, [number, number[]]> }

// Modülün yazma işlemleri yöntem ve yola göre dizilir; numara o dizideki yeridir. Aynı sürümün turları bu numaralarla birleştirilir.
export function turKapsami(o: KosuOzeti, uclar: readonly HaritaUcu[], izler: readonly string[]): TurKapsami {
  const l = kapsamaHesapla(uclar, izler);
  const denenen = denenenUclar(uclar, izler);
  const topla = (alan: 'okuma' | 'yazma'): [number, number] => [l.reduce((t, m) => t + m[alan][0], 0), l.reduce((t, m) => t + m[alan][1], 0)];
  const ad = (u: HaritaUcu): string => `${u.yontem} ${u.yol}`;
  return {
    s: BICIM, tur: turAdi(o), surum: o.taban, yazma: topla('yazma'), okuma: topla('okuma'),
    moduller: Object.fromEntries(l.filter((m) => m.yazma[1] > 0).map((m) => {
      const yazma = uclar.filter((u) => u.modul === m.modul && yazmaUcuMu(u)).sort((x, y) => (ad(x) < ad(y) ? -1 : 1));
      return [m.modul, [yazma.length, yazma.flatMap((u, i) => (denenen.has(u) ? [i] : []))]];
    })),
  };
}

const kacir = (m: string): string => m.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const satiri = (baslik: string, d: unknown): string => `::notice title=${baslik}::${kacir(JSON.stringify(d))}`;

export function ozetSatiri(o: TurOzeti): string {
  let x = o;
  while (JSON.stringify(x).length > ILETI_SINIRI && x.satirlar.length > 0) x = { ...x, satirlar: x.satirlar.slice(0, -1), fazla: x.fazla + 1 };
  return satiri('tur-ozeti', x);
}
export const kapsamSatiri = (k: TurKapsami): string => satiri('tur-kapsami', k);
