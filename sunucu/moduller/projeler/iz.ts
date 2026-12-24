import type { Db } from '#cekirdek/db.ts';
import type { KayitIzi } from '#paylasilan/kayit-izi.ts';
import { izleriEkle } from '../kisiler/disari.ts';
import { izSatirlari, type IzliTablo } from './sorgular.ts';

// Liste satırına "Açan / düzenleyen" izini ekler (5047). Yalnız liste cevaplarında çağrılır; görünmeyen satır buraya gelmez.
export async function izEkle<T extends { id: number }>(db: Db, tablo: IzliTablo, satirlar: readonly T[]): Promise<(T & { iz: KayitIzi | undefined })[]> {
  return izleriEkle(db, satirlar, await izSatirlari(db, tablo, satirlar.map((s) => s.id)));
}
