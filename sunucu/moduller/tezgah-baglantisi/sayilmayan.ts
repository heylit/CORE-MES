import type { Db } from '#cekirdek/db.ts';
import { sistemAyariOku } from '../ayarlar/disari.ts';
import { sayilmayanListesi } from './deneme-kurallar.ts';

// "Sayılmayan programlar" ayarı (kart 4347 D4). Sayaç artışını sınıflayan her yol (Onayla farkı, Doğrudan yazımı, deneme sayfası, OEE,
// iş açılmadan uyarısı) listeyi buradan okur ki aynı artış her yerde aynı sayılsın (Risk n1).
export const SAYILMAYAN_PROGRAMLAR_AYARI = 'tezgah-baglantisi.sayilmayan-programlar';

export async function sayilmayanProgramlar(db: Db): Promise<string[]> {
  return sayilmayanListesi((await sistemAyariOku(db, SAYILMAYAN_PROGRAMLAR_AYARI)) ?? '');
}
