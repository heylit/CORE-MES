import type { Db } from '#cekirdek/db.ts';
import { bulunamadi } from '#cekirdek/hata.ts';
import type { KesmeMalzemeGrubu } from '#paylasilan/sozlesme/proses-kural-sabitleri.ts';
import type { TakimOnerileriCevabi } from '#paylasilan/sozlesme/proses-takim-onerisi.ts';
import { malzemeOzellikOzeti } from '../geometri/disari.ts';
import { malzemeOzetleri } from '../malzemeler/disari.ts';
import { kesmeDegerleriListesi } from './kesme.ts';
import { takimGereksinimleri, type OnerilecekTakim } from './kurallar.ts';

// Takımhane aynı kattadır, ithal edilemez; bağı kablolama kurar. Bağ yoksa hata verilir: boş liste "uygun takım yok" sanılırdı.
export type TakimOkuyucusu = (db: Db) => Promise<{ takimlar: OnerilecekTakim[]; olcusuz: number }>;
let takimOkuyucusu: TakimOkuyucusu | null = null;
export const takimOkuyucusuKaydet = (o: TakimOkuyucusu | null): void => { takimOkuyucusu = o; };

// Takım önerisi (4409, CAPP K5): yalnız okur; takım ayrılmaz, stok hareketi yazılmaz.
export async function takimOnerileri(db: Db, malzemeNo: number, grup: KesmeMalzemeGrubu | null): Promise<TakimOnerileriCevabi> {
  if (!(await malzemeOzetleri(db, [malzemeNo])).has(malzemeNo)) throw bulunamadi('Malzeme kartı bulunamadı.');
  const sekil = await malzemeOzellikOzeti(db, malzemeNo);
  if (sekil.ozellik === null) return { sekil: sekil.durum, gereksinimler: [], olcusuzKart: 0 };
  if (takimOkuyucusu === null) throw new Error('Takım okuyucusu bağlı değil (kablolama).');
  const { takimlar, olcusuz } = await takimOkuyucusu(db);
  const kesme = grup === null ? [] : (await kesmeDegerleriListesi(db)).degerler.filter((k) => k.aktif);
  return { sekil: sekil.durum, gereksinimler: takimGereksinimleri(sekil.ozellik, takimlar, grup, kesme), olcusuzKart: olcusuz };
}
