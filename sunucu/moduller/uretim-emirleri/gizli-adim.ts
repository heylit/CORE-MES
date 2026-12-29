import type { Db } from '#cekirdek/db.ts';
import { grupla, gorunenAdimlar, type OnculluAdim } from './kurallar.ts';
import { gizliAdimlar } from './sorgular.ts';

// Emirlerin ekranda ve planda görünen adımları (5453); sıra korunur. Adet, malzeme payı ve katılma hesabı bütün adımlarla yapılır, bunu çağırmaz.
export async function gorunenIsEmirleri<T extends OnculluAdim>(db: Db, adimlar: readonly T[], emri: (a: T) => number): Promise<T[]> {
  const emreGore = grupla([...adimlar], emri);
  const gizli = await gizliAdimlar(db, [...emreGore.keys()]);
  return gizli.size === 0 ? [...adimlar] : [...emreGore.values()].flatMap((l) => gorunenAdimlar(l, gizli));
}
