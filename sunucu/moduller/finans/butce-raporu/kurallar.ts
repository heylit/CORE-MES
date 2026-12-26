import { kurlaKurus, kurusaCevir, kurusBol } from '#paylasilan/finans-motor/kdv.ts';
import { BUTCE_GIDER_KALEMLERI, type ButceGiderKalemi } from '#paylasilan/sozlesme/finans.ts';
import type { YilButcesiKalemi } from '#paylasilan/sozlesme/yil-butcesi.ts';

// Tutarlar TL kuruş. Birim boşsa bütçede "Şirket geneli", giderde birimi yazılmamış demektir; ikisi aynı satırda kıyaslanır.
export interface ButceKaydi { birimNo: number | null; kalem: YilButcesiKalemi; ay: number; kurus: number }
export interface GiderPayi { birimNo: number | null; kalem: ButceGiderKalemi | null; ay: number; kurus: number }
export interface BaglananPayi { birimNo: number | null; kalem: ButceGiderKalemi | null; kurus: number }
export interface GelirPayi { ay: number; kurus: number }

// Faturanın satın almadaki dağılımı (belge para biriminde kuruş); siparişsiz belgede yoktur.
export interface SatinAlmaPayi { paylar: readonly { birimNo: number | null; kalem: ButceGiderKalemi | null; kurus: number }[]; belgeyeKalan: number }
export interface GiderBelgesi { ay: number; tutar: string; kur: string; iade: boolean; birimNo: number | null; kalem: ButceGiderKalemi | null; dagilim: SatinAlmaPayi | null }
// Belge kendi kuruyla TL'ye çevrilir ve paylara kuruşu tam bölünür. İade, iade edilen faturanın paylarıyla düşer.
export function gideriBol(b: GiderBelgesi): GiderPayi[] {
  const isaret = b.iade ? -1 : 1;
  const parcalar = [...b.dagilim?.paylar ?? [], { birimNo: b.birimNo, kalem: b.kalem, kurus: b.dagilim === null ? 1 : b.dagilim.belgeyeKalan }].filter((x) => x.kurus > 0);
  return kurusBol(kurlaKurus(kurusaCevir(b.tutar), b.kur), parcalar.map((x) => BigInt(x.kurus)))
    .map((k, i) => ({ birimNo: parcalar[i]!.birimNo, kalem: parcalar[i]!.kalem, ay: b.ay, kurus: isaret * Number(k) }));
}

// Bağlanan, beklenen teslimin yılına yazılır; termini boş ya da geçmiş, teslimi bitmiş sipariş bu yılındır.
export const baglananYili = (x: { termin: string | null; teslimBitti: boolean }, bugun: string): number =>
  Number((!x.teslimBitti && x.termin !== null && x.termin > bugun ? x.termin : bugun).slice(0, 4));

// 'hepsi' yalnız bütün birimleri görebilene verilir. Personel görülmüyorsa satır hesaptan önce çıkar: toplam, oran ve tahminden
// farkla bulunabilecek bir iz kalmaz.
export interface Kapsam { birim: 'hepsi' | number | null; personel: boolean }
// Müdür yalnız yöneticisi olduğu birimi, personel hariç görür. Boş dönerse istenen birim ona kapalıdır.
export interface RaporGoreni { tam: boolean; birimler: readonly number[] }
export function raporKapsami(goren: RaporGoreni, istenen: Kapsam['birim'] | undefined): Kapsam | null {
  if (goren.tam) return { birim: istenen === undefined ? 'hepsi' : istenen, personel: true };
  const birim = istenen === undefined ? goren.birimler[0] : istenen;
  return typeof birim === 'number' && goren.birimler.includes(birim) ? { birim, personel: false } : null;
}
const kapsamda = (k: Kapsam) => (x: { birimNo: number | null; kalem: string | null }): boolean =>
  (k.birim === 'hepsi' || x.birimNo === k.birim) && (k.personel || x.kalem !== 'personel');

export interface Donem { butce: number | null; gerceklesen: number; sapma: number | null }
export interface RaporSatiri {
  // Boş kalem: satın alma kategorisinin kalemi eşlenmemiş gider; bütçesi yoktur.
  kalem: YilButcesiKalemi | null;
  ay: Donem; birikimli: Donem & { oran: number | null; sinirAsildi: boolean };
  baglanan: number; yillikButce: number | null; tahmin: number; butcesizAy: number;
}
export interface RaporGirdisi {
  yil: number; ay: number; bugun: string; kapsam: Kapsam;
  butce: readonly ButceKaydi[]; giderler: readonly GiderPayi[]; gelirler: readonly GelirPayi[]; baglananlar: readonly BaglananPayi[];
}
export const SAPMA_SINIRI_YUZDE = 10;

// Birikimli sapma bütçenin yüzde 10'unu geçerse neden istenir; gelirde kötü yön eksik kalmaktır. Bütçesi sıfır ya da boşsa oran yazılmaz.
export function sapmaDurumu(gelir: boolean, butce: number | null, gerceklesen: number): { sapma: number | null; oran: number | null; sinirAsildi: boolean } {
  if (butce === null) return { sapma: null, oran: null, sinirAsildi: false };
  const sapma = gerceklesen - butce, kotu = gelir ? -sapma : sapma;
  return { sapma, oran: butce === 0 ? null : Math.round((sapma / butce) * 10_000) / 100, sinirAsildi: butce === 0 ? kotu > 0 : kotu * 100 > butce * SAPMA_SINIRI_YUZDE };
}

const topla = (l: readonly { kurus: number }[]): number => l.reduce((t, x) => t + x.kurus, 0);
const toplaVarsa = (l: readonly { kurus: number }[]): number | null => (l.length === 0 ? null : topla(l));

function satir(g: RaporGirdisi, kalem: YilButcesiKalemi | null, butce: readonly ButceKaydi[], gercek: readonly { ay: number; kurus: number }[], baglanan: number): RaporSatiri {
  const gelir = kalem === 'gelir';
  const ayB = toplaVarsa(butce.filter((b) => b.ay === g.ay)), ayG = topla(gercek.filter((x) => x.ay === g.ay));
  const birB = toplaVarsa(butce.filter((b) => b.ay <= g.ay)), birG = topla(gercek.filter((x) => x.ay <= g.ay));
  const buAy = Number(g.bugun.slice(0, 4)) === g.yil ? Number(g.bugun.slice(5, 7)) : Number(g.bugun.slice(0, 4)) > g.yil ? 13 : 0;
  let tahmin = 0, butcesizAy = 0;
  for (let ay = 1; ay <= 12; ay += 1) {
    const b = toplaVarsa(butce.filter((x) => x.ay === ay)), t = topla(gercek.filter((x) => x.ay === ay));
    if (ay >= buAy && b === null) butcesizAy += 1;
    tahmin += ay < buAy ? t : Math.max(b ?? 0, t);
  }
  // Süren ayın bütçesi bütün aydır: gelirin eksiği ay bitmeden sapma değildir; gider aşımı her gün aşımdır.
  const durum = sapmaDurumu(gelir, birB, birG);
  return {
    kalem, ay: { butce: ayB, gerceklesen: ayG, sapma: ayB === null ? null : ayG - ayB },
    birikimli: { butce: birB, gerceklesen: birG, ...durum, sinirAsildi: durum.sinirAsildi && (!gelir || g.ay < buAy) },
    baglanan, yillikButce: toplaVarsa(butce), tahmin, butcesizAy,
  };
}

export interface Rapor { satirlar: RaporSatiri[]; giderToplami: RaporSatiri }
export function gerceklesmeRaporu(g: RaporGirdisi): Rapor {
  const icinde = kapsamda(g.kapsam);
  const butce = g.butce.filter(icinde), giderler = g.giderler.filter(icinde), baglananlar = g.baglananlar.filter(icinde);
  const kalemler = BUTCE_GIDER_KALEMLERI.filter((k) => g.kapsam.personel || k !== 'personel');
  const satirlar = kalemler.map((k) => satir(g, k, butce.filter((b) => b.kalem === k), giderler.filter((x) => x.kalem === k), topla(baglananlar.filter((x) => x.kalem === k))));
  const kalemsiz = giderler.filter((x) => x.kalem === null), kalemsizBaglanan = topla(baglananlar.filter((x) => x.kalem === null));
  if (kalemsiz.length > 0 || kalemsizBaglanan > 0) satirlar.push(satir(g, null, [], kalemsiz, kalemsizBaglanan));
  // Toplamın tahmini satırlarınkinin toplamıdır; ay toplamından hesaplansaydı bir kalemin aşımı ötekinin boşluğunda kaybolurdu.
  const giderToplami = { ...satir(g, null, butce.filter((b) => b.kalem !== 'gelir'), giderler, topla(baglananlar)), tahmin: satirlar.reduce((t, x) => t + x.tahmin, 0) };
  // Satışın birimi yoktur: gelir yalnız bütün birimlerin raporunda kıyaslanır.
  if (g.kapsam.birim === 'hepsi') satirlar.unshift(satir(g, 'gelir', butce.filter((b) => b.kalem === 'gelir'), g.gelirler, 0));
  return { satirlar, giderToplami };
}

// Sapmanın nedeni: aynı kapsam ve kalemde seçilen aya kadar yazılmış son not. Önceki ayın notu gösterilir ama bu ayın nedeni sayılmaz.
export interface SapmaNotuKaydi { ay: number; birim: Kapsam['birim']; kalem: YilButcesiKalemi; butceKurus: number; gerceklesenKurus: number }
export function satirinNotu<T extends SapmaNotuKaydi>(yenidenEskiye: readonly T[], birim: Kapsam['birim'], ay: number, s: RaporSatiri): (T & { eskiTutar: boolean }) | null {
  const uyan = yenidenEskiye.filter((n) => n.kalem === s.kalem && n.birim === birim && n.ay <= ay);
  const son = uyan.reduce<T | null>((e, n) => (e === null || n.ay > e.ay ? n : e), null);
  return son && { ...son, eskiTutar: son.ay === ay && (son.butceKurus !== s.birikimli.butce || son.gerceklesenKurus !== s.birikimli.gerceklesen) };
}
export const nedenBekleyenler = (satirlar: readonly RaporSatiri[], notlar: readonly SapmaNotuKaydi[], birim: Kapsam['birim'], ay: number): { birim: Kapsam['birim']; kalem: YilButcesiKalemi }[] =>
  satirlar.flatMap((s) => (s.kalem !== null && s.birikimli.sinirAsildi && satirinNotu(notlar, birim, ay, s)?.ay !== ay ? [{ birim, kalem: s.kalem }] : []));
