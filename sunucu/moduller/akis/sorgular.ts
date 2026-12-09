import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';

// Modülün tablosu yoktur; kaynak kayıtları sahiplerinin disari.ts fonksiyonlarıyla okunur. Burada yalnız veritabanının saati.
export async function simdi(db: Db): Promise<string> {
  const satir = await db.tek<{ an: string }>(`SELECT ${zamanMetni('now()')} AS an`);
  if (satir === null) throw new Error('Veritabanı saati okunamadı.');
  return satir.an;
}

// 4276: özel aralığın sınırları tesis günüyle (oturumun saat dilimi tesisindir, db.ts): bas gününün başı, bit'in ertesi gününün başı (hariç).
export async function gunAraligi(db: Db, bas: string, bit: string): Promise<{ bas: string; bit: string }> {
  const satir = await db.tek<{ bas: string; bit: string }>(
    `SELECT ${zamanMetni('$1::date::timestamptz')} AS bas, ${zamanMetni('($2::date + 1)::timestamptz')} AS bit`, [bas, bit]);
  if (satir === null) throw new Error('Gün aralığı okunamadı.');
  return satir;
}
