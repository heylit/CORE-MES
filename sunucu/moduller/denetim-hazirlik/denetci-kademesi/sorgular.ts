import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { DenetciKademesi } from '#paylasilan/sozlesme/denetim-plani.ts';

// Denetçi kademesinin SQL'i. Satır yalnız eklenir; kişinin geçerli kademesi son satırıdır.
export interface KademeSatiri { id: number; kisiId: number; kademe: DenetciKademesi; dayanak: string; gecerlilik: string; yazanId: number; zaman: string }
export const kademeSatirlari = (db: Db): Promise<KademeSatiri[]> =>
  db.sorgu<KademeSatiri>(
    `SELECT id, kisi_id AS "kisiId", kademe, dayanak, gecerlilik::text AS gecerlilik, yazan_id AS "yazanId", ${zamanMetni('zaman')} AS zaman
       FROM denetim_hazirlik_denetci_kademesi ORDER BY id DESC`);
export async function kademeEkle(db: Db, g: { kisiId: number; kademe: DenetciKademesi; dayanak: string; gecerlilik: string }, yazanId: number): Promise<void> {
  await db.sorgu('INSERT INTO denetim_hazirlik_denetci_kademesi (kisi_id, kademe, dayanak, gecerlilik, yazan_id) VALUES ($1, $2, $3, $4, $5)',
    [g.kisiId, g.kademe, g.dayanak, g.gecerlilik, yazanId]);
}
