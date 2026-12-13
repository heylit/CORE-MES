import { readFile } from 'node:fs/promises';
import type { YaziTipleri } from './belge-pdf.ts';

// Sunucu için: PDF yazı tipleri depodaki dosyalardır (paketle gelir, dış adres yok); ilk belgede bir kez okunur. İstemci bunu
// ithal etmez (değer ithali listesinde değil); tarayıcı aynı dosyaları `istemci/src/ortak/pdf/yazi-tipi.ts` ile indirir.
let bekleyen: Promise<YaziTipleri> | null = null;
const oku = (ad: string) => readFile(new URL(`./yazi-tipleri/${ad}`, import.meta.url));

export function sunucuYaziTipleri(): Promise<YaziTipleri> {
  bekleyen ??= Promise.all([oku('LiberationSans-Regular.ttf'), oku('LiberationSans-Bold.ttf')])
    .then(([normal, kalin]) => ({ normal, kalin }))
    .catch((h: unknown) => { bekleyen = null; throw h; });
  return bekleyen;
}

// 4441: satın alma formlarının (eski form düzeni) yazı tipi Carlito'dur (referans formun yazı tipiyle aynı ölçülü). Dosya okunamazsa
// form Liberation Sans ile basılır: belge yine çıkar, yalnız satır kırılmaları biraz değişir.
let formBekleyen: Promise<YaziTipleri> | null = null;
export function formYaziTipleri(okuyucu: (ad: string) => Promise<Uint8Array> = oku): Promise<YaziTipleri> {
  const yukle = () => Promise.all([okuyucu('Carlito-Regular.ttf'), okuyucu('Carlito-Bold.ttf')])
    .then(([normal, kalin]): YaziTipleri => ({ normal, kalin }))
    .catch(() => sunucuYaziTipleri());
  if (okuyucu !== oku) return yukle();
  formBekleyen ??= yukle();
  return formBekleyen;
}
