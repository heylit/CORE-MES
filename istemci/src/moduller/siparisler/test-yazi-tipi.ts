import { readFileSync } from 'node:fs';
import type { YaziTipleri } from '../../ortak/pdf/index.ts';

// Yardımcı: PDF testleri formu gerçek yazı tipiyle basar (yerleşik yazı tipinde Türkçe harf yok). Dosya depodaki form yazı tipidir
// (Carlito); tarayıcı aynı dosyayı ortak/pdf/yazi-tipi.ts ile indirir. Yalnız testler ithal eder.
// Vitest istemci klasöründe ya da depo kökünde başlar; yol depo kökünden kurulur.
const oku = (ad: string) => new Uint8Array(readFileSync(`${process.cwd().replace(/\/istemci$/, '')}/paylasilan/pdf/yazi-tipleri/${ad}`));

export const testFormYaziTipleri = (): YaziTipleri => ({ normal: oku('Carlito-Regular.ttf'), kalin: oku('Carlito-Bold.ttf') });
