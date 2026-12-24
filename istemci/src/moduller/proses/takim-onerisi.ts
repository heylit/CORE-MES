import { TAKIM_MALZEMELERI, type KesmeMalzemeGrubu, type TakimMalzemesi } from '#paylasilan/sozlesme/proses-kural-sabitleri.ts';
import type { OnerilenKesme, TakimGereksinimi, TakimOnerisi } from '#paylasilan/sozlesme/proses-takim-onerisi.ts';
import { ISLEME_ADI, TAKIM_MALZEMESI_ADI } from './kesme-degeri.ts';
import type { OpSatiri } from './on-rota-taslak.ts';

export const TAKIM_NOTU_SINIRI = 200;
// Bundan kısa kalan kaynak neyin kaynağı olduğunu söylemez; o zaman not hiç yazılmaz.
const KAYNAK_EN_KISA = 8;

export const sayi = (x: number, hane = 4): string => x.toLocaleString('tr-TR', { maximumFractionDigits: hane, useGrouping: false });

// Takımın malzemesi listesi: girilmiş değerler, sonra değeri olmayan malzemeler. Yalnız değeri olanlar dursa HSS matkapta tek seçenek karbür
// kalır, düşünmeden seçilirdi.
// Seçim içerikle tutulur: pencere açıkken liste yenilenip araya satır girerse sıra numarası başka malzemeye kayardı. Aynı içerik bir kez durur.
export interface MalzemeSecenegi { deger: string; malzeme: TakimMalzemesi; kesme: OnerilenKesme | null }
export const malzemeSecenekleri = (kesme: readonly OnerilenKesme[]): MalzemeSecenegi[] => [
  ...new Map(kesme.map((k) => {
    const deger = JSON.stringify([k.takimMalzemesi, k.isleme, k.vc, k.ilerleme, k.kaynak]);
    return [deger, { deger, malzeme: k.takimMalzemesi, kesme: k }] as const;
  })).values(),
  ...TAKIM_MALZEMELERI.filter((m) => !kesme.some((k) => k.takimMalzemesi === m)).map((malzeme) => ({ deger: malzeme, malzeme, kesme: null })),
];

const AD_SOZCUKLERI: readonly (readonly [RegExp, readonly TakimMalzemesi[]])[] = [
  [/\bhss/, ['hss']], [/karb[uü]r|carbide/, ['karbur', 'kaplamali-karbur']], [/seramik/, ['seramik']], [/\bcbn\b/, ['cbn']], [/\bpcd\b/, ['pcd']],
];
// Kartın adı seçilenden başka bir malzemeyi yazıyorsa o malzeme ("HSS matkap" kartında karbür seçildi); durdurmaz, söylenir.
export function adCeliskisi(ad: string, secilen: TakimMalzemesi): string | null {
  const kucuk = ad.toLocaleLowerCase('tr-TR');
  const yazan = AD_SOZCUKLERI.filter(([r]) => r.test(kucuk)).map(([, m]) => m);
  return yazan.length === 0 || yazan.some((m) => m.includes(secilen)) ? null : TAKIM_MALZEMESI_ADI[yazan[0]![0]!];
}

// Penceredeki satır: gereksinim başına bir takım; uygun takımı olmayan gereksinimde takım null. kesme, kullanıcının takımın malzemesine göre
// seçtiği değerdir: kartta malzeme yazmaz, seçilmeden karbür değeri HSS takımın notuna gidebilirdi.
export interface TakimSecenegi {
  anahtar: string; gerek: TakimGereksinimi; sira: number; takim: TakimOnerisi | null; malzeme: TakimMalzemesi | null; kesme: OnerilenKesme | null;
}
export const secenekler = (gereksinimler: readonly TakimGereksinimi[], kesmeSecimi: Readonly<Record<string, string>> = {}): TakimSecenegi[] =>
  gereksinimler.flatMap((gerek, sira): TakimSecenegi[] => (gerek.takimlar.length === 0 ? [{ anahtar: String(sira), gerek, sira, takim: null, malzeme: null, kesme: null }]
    : gerek.takimlar.map((takim) => {
      const anahtar = `${String(sira)}|${takim.kod}`;
      const secilen = malzemeSecenekleri(takim.kesme).find((m) => m.deger === kesmeSecimi[anahtar]);
      return { anahtar, gerek, sira, takim, malzeme: secilen?.malzeme ?? null, kesme: secilen?.kesme ?? null };
    })));

export const ilerlemeBirimi = (g: Pick<TakimGereksinimi, 'tur'>): string => (g.tur === 'freze' ? 'mm/diş' : 'mm/dev');
export const kesmeAdi = (k: OnerilenKesme): string => (k.isleme === 'ayrimsiz' ? TAKIM_MALZEMESI_ADI[k.takimMalzemesi] : `${TAKIM_MALZEMESI_ADI[k.takimMalzemesi]}, ${ISLEME_ADI[k.isleme]}`);
export const malzemeSecenegiAdi = ({ malzeme, kesme: k }: MalzemeSecenegi): string =>
  (k === null ? `${TAKIM_MALZEMESI_ADI[malzeme]} · değer girilmemiş` : `${kesmeAdi(k)} · ${sayi(k.vc)} m/dk · ${k.kaynak}`);

// Operasyon takım notu (en çok 200 harf). Yalnız kaynak metni kısalır: kod ya da değer kesilirse yanlış takım ya da yanlış hız okunur.
// Sığmıyorsa null.
export function takimNotuKur(eski: string, secilen: readonly TakimSecenegi[], grup: KesmeMalzemeGrubu | null): string | null {
  const kur = (kaynakBoyu: number): string => {
    const parcalar = secilen.flatMap(({ takim, kesme, gerek }) => {
      if (takim === null) return [];
      const ad = `${takim.kod} Ø${sayi(takim.capMm)}`;
      if (kesme === null) return [ad];
      const kaynak = kesme.kaynak.length > kaynakBoyu ? `${kesme.kaynak.slice(0, kaynakBoyu - 1).trimEnd()}…` : kesme.kaynak;
      return [`${ad} ${grup ?? ''} ${kesmeAdi(kesme)}: Vc ${sayi(kesme.vc)} m/dk, f ${sayi(kesme.ilerleme)} ${ilerlemeBirimi(gerek)}, hesap n ${String(kesme.devir)} (${kaynak})`];
    });
    return [...(eski.trim() === '' ? [] : [eski.trim()]), ...new Set(parcalar)].join('; ');
  };
  const enUzun = Math.max(KAYNAK_EN_KISA, ...secilen.map((s) => s.kesme?.kaynak.length ?? 0));
  for (let boy = enUzun; boy >= KAYNAK_EN_KISA; boy -= 1) {
    const not = kur(boy);
    if (not.length <= TAKIM_NOTU_SINIRI) return not;
  }
  return null;
}

// "Mevcut" yalnız nottaki bütün takımlar raftaysa yazılır. Rafta olmayan takım seçildiyse ya da eski not kalıyorsa (oradaki takımlar bilinmez)
// yazılı durum kalır, boşsa "Bilinmiyor" olur (not durumsuz kaydedilemez).
export const yeniTakimDurumu = (eski: string, secilen: readonly TakimSecenegi[], eskiNotKalir: boolean): string =>
  (!eskiNotKalir && secilen.every((s) => s.takim !== null && s.takim.raf > 0) ? 'mevcut' : eski === '' ? 'bilinmiyor' : eski);

export interface TakimUygulamasi { k: string; opNo: string; takim: string; takimNotu: string }
export const takimlariUygula = (liste: readonly OpSatiri[], u: TakimUygulamasi): OpSatiri[] =>
  liste.map((o) => (o.k === u.k ? { ...o, takim: u.takim, takimNotu: u.takimNotu } : o));
export const takimBildirimi = (u: TakimUygulamasi): string => `OP ${u.opNo} takım notu yazıldı; kaydetmeden saklanmaz.`;
