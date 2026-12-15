import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { BES_OLCU, resimOlcusu } from './teslim-kontrolleri.ts';

// Resim listesi (4505 P8): ekranı değişen dilimde teslimden önce hangi resmin beklendiğini tek listede basar.
// 4500 D4'te yetkisiz hal resimsiz kaldı ve Arayüz turu yalnız bunun için döndü; liste eksiği kapıda gösterir.
// Ön izleme adım dosyası yalnız metin olarak okunur, çalıştırılmaz (teslim-denetle kod çalıştırmaz).

export type Olcu = (typeof BES_OLCU)[number];

export interface ResimListesi {
  olcuEksik: Olcu[];
  // Ön izleme adım dosyasındaki her sayfa ve resmi olmayan ölçüleri (hiç resmi yoksa beş ölçü).
  sayfalar: { yol: string; eksik: Olcu[] }[];
  // Yetki kapısı değiştiyse "yetkisiz" adlı resim 1280 ve 360'ta; değişmediyse null.
  yetkisiz: { eksik: ('1280' | '360')[] } | null;
}

// `akislar: [{ yol: '/x', ... }]` satırlarından sayfa yolları; tırnak türü fark etmez, şablon dizgesi ve sahte API yolu alınmaz.
export function adimYollari(metin: string): string[] {
  const yollar = new Set<string>();
  for (const m of metin.matchAll(/\byol\s*:\s*(['"])(\/[^'"\s]*)\1/g)) if (m[2] && !m[2].startsWith('/api/')) yollar.add(m[2]);
  return [...yollar];
}

// Adım adları (küçük harf, rakam, "-"); alternatif öneki ("a-", "b-") atılır: resim çoğu zaman adımın adını taşır.
export function adimAdlari(metin: string): string[] {
  const adlar = new Set<string>();
  for (const m of metin.matchAll(/\bad\s*:\s*(['"])([a-z0-9][a-z0-9-]*)\1/g)) {
    const ad = (m[2] ?? '').replace(/^[a-e]-/, '');
    if (ad.length >= 4) adlar.add(ad);
  }
  return [...adlar];
}

// ekran-testleri/resim.spec.ts dosyaAdi ile aynı: "/stok/hareketler?sekme=a" -> "stok-hareketler-sekme-a".
export const yolAdi = (yol: string): string => yol.replace(/^\/+/, '').replace(/[^a-z0-9-]+/gi, '-').replace(/-+$/, '').toLowerCase() || 'kok';

// Yazarlar resmi rota adıyla (resim.spec), son parçayla ya da adım adıyla adlandırıyor; biri adda geçerse o sayfanın resmidir.
// Adımların hangi akışa ait olduğu metinden güvenle çıkmıyor (değişkenle verilebiliyor); bu yüzden uyarı düzeyindedir.
function sayfaResmiMi(resim: string, yol: string, adlar: readonly string[]): boolean {
  const ad = basename(resim).toLowerCase();
  const yolu = yol.split('?')[0] ?? yol;
  const son = yolAdi(yolu.split('/').filter(Boolean).at(-1) ?? '');
  return ad.includes(yolAdi(yolu)) || (son.length >= 4 && ad.includes(son)) || adlar.some((a) => ad.includes(a));
}

export function resimListesi(resimler: readonly string[], sayfalar: readonly string[], yetkiDegisti: boolean, adlar: readonly string[] = []): ResimListesi {
  const olculeri = (liste: readonly string[]) => new Set(liste.map(resimOlcusu));
  const varOlan = olculeri(resimler);
  const yetkisizOlcu = olculeri(resimler.filter((r) => /yetkisiz/i.test(basename(r))));
  const yetkisizEksik: ('1280' | '360')[] = [];
  if (!yetkisizOlcu.has('1280x1000') && !yetkisizOlcu.has('1280x800')) yetkisizEksik.push('1280');
  if (!yetkisizOlcu.has('360') && !yetkisizOlcu.has('360-130')) yetkisizEksik.push('360');
  return {
    olcuEksik: BES_OLCU.filter((o) => !varOlan.has(o)),
    sayfalar: sayfalar.map((yol) => {
      const bu = olculeri(resimler.filter((r) => sayfaResmiMi(r, yol, adlar)));
      return { yol, eksik: BES_OLCU.filter((o) => !bu.has(o)) };
    }),
    yetkisiz: yetkiDegisti ? { eksik: yetkisizEksik } : null,
  };
}

// Adım dosyası kart klasöründe: "<kart>/onizleme/adimlar.mjs"; dilim klasörü "<kart>/D1" ya da "<kart>-D1".
export function adimDosyasiBul(klasor: string): string | null {
  const kart = /^(\d{3,5})-/.exec(basename(klasor))?.[1];
  const adaylar = [join(klasor, 'onizleme', 'adimlar.mjs'), join(klasor, '..', 'onizleme', 'adimlar.mjs'), ...(kart === undefined ? [] : [join(klasor, '..', kart, 'onizleme', 'adimlar.mjs')])];
  return adaylar.find((y) => existsSync(y)) ?? null;
}

export function onizlemeAdimlariOku(klasor: string): { yollar: string[]; adlar: string[] } {
  const yol = adimDosyasiBul(klasor);
  if (yol === null) return { yollar: [], adlar: [] };
  const metin = readFileSync(yol, 'utf8');
  return { yollar: adimYollari(metin), adlar: adimAdlari(metin) };
}

export function listeSatirlari(l: ResimListesi): string[] {
  const durum = (eksik: readonly string[]) => (eksik.length ? `eksik ${eksik.join(', ')}` : 'tam');
  const satirlar = [`RESIM LISTESI beş ölçü (${BES_OLCU.join(', ')}): ${durum(l.olcuEksik)}`];
  for (const s of l.sayfalar) satirlar.push(`RESIM LISTESI sayfa ${s.yol}: ${durum(s.eksik)}`);
  if (l.yetkisiz) satirlar.push(`RESIM LISTESI yetkisiz hal (adında "yetkisiz", 1280 ve 360): ${durum(l.yetkisiz.eksik)}`);
  return satirlar;
}
