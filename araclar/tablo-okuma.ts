import { existsSync, readFileSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join, posix } from 'node:path';
import { OKUR, sqlAyikla, tabloSahipleri } from './tablo-sahipligi.ts';

// Kural m (4232): modül başka modülün tablosunu SQL'de okumaz; veriyi sahibinin disari.ts'inden alır (CLAUDE.md yapı kuralı 2).
// Sahip haritadaki hesaptır (`npm run harita`, Tablolar): tabloya yazan tek modül, yazan yoksa kuran göçün adındaki modül.
// Sahibi belirsiz tablo denetlenmez; uydurulmaz. Yalnız sorgular.ts okunur (SQL başka yerde kural e'dir), testler dışarıdadır.
// Bugünkü okumalar istisna dosyasında dosya ve tablo çiftiyle durur; yenisi durdurur, kalkan istisna bildirilir.

export interface TabloOkumasi {
  dosya: string;
  satir: number;
  modul: string;
  tablo: string;
  sahip: string;
}

export interface Istisna {
  dosya: string;
  tablo: string;
  kart: string;
}

export const ISTISNA_DOSYASI = 'araclar/tablo-okuma-istisna.json';

// Sınır aracındaki modulAdi ile aynı: yalnız sunucu modülü. O dosya ithal edilmez (bkz. tablo-sahipligi.ts başı).
const modulAdi = (dosya: string): string | null => /^sunucu\/moduller\/([^/]+)\//.exec(dosya)?.[1] ?? null;

const sorguDosyasiMi = (dosya: string): boolean => modulAdi(dosya) !== null && posix.basename(dosya) === 'sorgular.ts';

// Dizgeler başladıkları satırla; yorum atılır. Şablon dizgedeki `${...}` dizgenin parçası sayılır: içindeki ad SQL değildir ama
// FROM/JOIN ardından gelmedikçe eşleşmez.
export function dizgeler(icerik: string): Array<{ satir: number; metin: string }> {
  const sonuc: Array<{ satir: number; metin: string }> = [];
  let satir = 1;
  let i = 0;
  const ilerle = (son: number): void => {
    for (let j = i; j < son; j += 1) if (icerik[j] === '\n') satir += 1;
    i = son;
  };
  while (i < icerik.length) {
    const c = icerik[i] ?? '';
    if (icerik.startsWith('//', i)) {
      const son = icerik.indexOf('\n', i);
      ilerle(son < 0 ? icerik.length : son);
    } else if (icerik.startsWith('/*', i)) {
      const son = icerik.indexOf('*/', i + 2);
      ilerle(son < 0 ? icerik.length : son + 2);
    } else if (c === "'" || c === '"' || c === '`') {
      let son = i + 1;
      while (son < icerik.length && icerik[son] !== c) son += icerik[son] === '\\' ? 2 : 1;
      sonuc.push({ satir, metin: icerik.slice(i + 1, son) });
      ilerle(Math.min(son + 1, icerik.length));
    } else {
      ilerle(i + 1);
    }
  }
  return sonuc;
}

export function dosyaOkumalari(dosya: string, icerik: string, sahipler: ReadonlyMap<string, string>): TabloOkumasi[] {
  const modul = modulAdi(dosya);
  if (modul === null || !sorguDosyasiMi(dosya)) return [];
  const sonuc: TabloOkumasi[] = [];
  for (const { satir, metin } of dizgeler(icerik)) {
    const sql = sqlAyikla(metin);
    for (const desen of OKUR) {
      for (const e of sql.matchAll(desen)) {
        const tablo = (e[1] ?? '').toLowerCase();
        const sahip = sahipler.get(tablo);
        if (sahip === undefined || sahip === modul) continue;
        sonuc.push({ dosya, satir: satir + (sql.slice(0, e.index).match(/\n/g)?.length ?? 0), modul, tablo, sahip });
      }
    }
  }
  return sonuc;
}

const istisnaMi = (d: unknown): d is Istisna =>
  typeof d === 'object' && d !== null && ['dosya', 'tablo', 'kart'].every((a) => typeof (d as Record<string, unknown>)[a] === 'string');

// Bozuk dosya sessizce boş liste sayılmaz: bütün eski okumalar birden kırmızıya döner ya da yanlış yeşil verirdi.
export function istisnalariOku(kok: string): Istisna[] {
  const yol = join(kok, ISTISNA_DOSYASI);
  if (!existsSync(yol)) return [];
  const veri = JSON.parse(readFileSync(yol, 'utf8')) as { istisnalar?: unknown };
  if (!Array.isArray(veri.istisnalar) || !veri.istisnalar.every(istisnaMi)) {
    throw new Error(`${ISTISNA_DOSYASI} bozuk: "istisnalar" dosya, tablo ve kart taşıyan kayıtların listesi olmalı`);
  }
  return veri.istisnalar;
}

export interface IstisnayaGore {
  yeni: TabloOkumasi[];
  istisnada: number;
  // Artık okunmayan istisna: listeden düşürülebilir (durdurmaz).
  kalkan: Istisna[];
}

export function istisnayaGore(okumalar: readonly TabloOkumasi[], istisnalar: readonly Istisna[]): IstisnayaGore {
  const anahtar = (dosya: string, tablo: string): string => `${dosya} ${tablo}`;
  const izinli = new Set(istisnalar.map((i) => anahtar(i.dosya, i.tablo)));
  const gorulen = new Set(okumalar.map((o) => anahtar(o.dosya, o.tablo)));
  const yeni = okumalar.filter((o) => !izinli.has(anahtar(o.dosya, o.tablo)));
  return {
    yeni,
    istisnada: okumalar.length - yeni.length,
    kalkan: istisnalar.filter((i) => !gorulen.has(anahtar(i.dosya, i.tablo))),
  };
}

export const okumaSatiri = (o: TabloOkumasi): string =>
  `${o.dosya}:${String(o.satir)} [kural m] ${o.modul} modülü ${o.sahip} modülünün tablosunu okuyor (${o.tablo}); veri sahibinin disari.ts'inden alınır`;

export async function depoOkumalari(kok: string): Promise<{ dosyaSayisi: number; okumalar: TabloOkumasi[] }> {
  if (!existsSync(join(kok, 'sunucu/moduller'))) return { dosyaSayisi: 0, okumalar: [] };
  const sahipler = await tabloSahipleri(kok);
  const dosyalar = (await readdir(join(kok, 'sunucu/moduller'), { recursive: true }))
    .map((yol) => `sunucu/moduller/${yol.split(/[\\/]/).join('/')}`).filter(sorguDosyasiMi).sort();
  const okumalar: TabloOkumasi[] = [];
  for (const dosya of dosyalar) okumalar.push(...dosyaOkumalari(dosya, await readFile(join(kok, dosya), 'utf8'), sahipler));
  return { dosyaSayisi: dosyalar.length, okumalar };
}
