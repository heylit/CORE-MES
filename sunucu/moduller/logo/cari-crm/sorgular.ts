import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { CariCrmSatiri } from './kurallar.ts';

// Okumanın başladığı an, Logo'ya sorulmadan önce alınır. Metindir: sürücünün Date'i mikrosaniyeyi yitirir, sıralama buna dayanır.
export async function okumaBaslangici(db: Db): Promise<string> {
  const r = await db.tek<{ an: string }>(`SELECT ${zamanMetni('clock_timestamp()')} AS an`);
  if (!r) throw new Error('Veritabanı saati okunamadı.');
  return r.an;
}

// Sonra başlayan okuma kazanır: toplu okuma sürerken yapılmış tek firma okumasını toplu okumanın eski cevabı ezmez.
// Kod sırası: aynı anda yazan iki okuma satırları aynı sırayla kilitler, birbirini kilitlemez.
export async function durumlariYaz(db: Db, satirlar: readonly CariCrmSatiri[], baslangic: string): Promise<void> {
  if (satirlar.length === 0) return;
  await db.sorgu(
    `INSERT INTO logo_cari_crm (kod, crm, son_okuma)
     SELECT k, c, $3::timestamptz FROM unnest($1::text[], $2::boolean[]) AS t(k, c) ORDER BY k
     ON CONFLICT (kod) DO UPDATE SET crm = EXCLUDED.crm, son_okuma = EXCLUDED.son_okuma WHERE logo_cari_crm.son_okuma < EXCLUDED.son_okuma`,
    [satirlar.map((x) => x.kod), satirlar.map((x) => x.crm), baslangic],
  );
}

// Logo cari listesinden de CRM listesinden de düşen kodun durumu artık bilinmiyordur.
export async function listedenDusenleriSil(db: Db, kodlar: readonly string[], baslangic: string): Promise<void> {
  await db.sorgu('DELETE FROM logo_cari_crm WHERE NOT (kod = ANY($1::text[])) AND son_okuma < $2::timestamptz', [kodlar, baslangic]);
}

export function durumlariOku(db: Db, kodlar: readonly string[]): Promise<CariCrmSatiri[]> {
  return db.sorgu<CariCrmSatiri>('SELECT kod, crm FROM logo_cari_crm WHERE kod = ANY($1::text[])', [kodlar]);
}
