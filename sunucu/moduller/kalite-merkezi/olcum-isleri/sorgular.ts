import type { Db } from '#cekirdek/db.ts';
import type { AcikNumune } from './kurallar.ts';

const ACIK = `SELECT n.id::int AS id, n.uretim_emri_id AS "uretimEmriId", n.op_no AS "opNo", n.neden, to_json(n.istendi) #>> '{}' AS istendi
  FROM kalite_merkezi_numune n WHERE NOT EXISTS (SELECT 1 FROM kalite_merkezi_numune_karari k WHERE k.numune_id = n.id)`;

// Yalnız başlıklar: kapanmış emrin numunesi sınırın içinde yer tutup yeni işi dışarıda bırakmasın diye süzme sınırdan önce yapılır.
export function acikNumuneBasliklari(db: Db, sinir: number): Promise<AcikNumune[]> {
  return db.sorgu(`${ACIK} ORDER BY n.id DESC LIMIT $1`, [sinir]);
}
export function emrinAcikNumuneleri(db: Db, uretimEmriId: number): Promise<AcikNumune[]> {
  return db.sorgu(`${ACIK} AND n.uretim_emri_id = $1 ORDER BY n.id`, [uretimEmriId]);
}
export async function numuneleriKilitle(db: Db, idler: readonly number[]): Promise<void> {
  await db.sorgu('SELECT id FROM kalite_merkezi_numune WHERE id = ANY($1::bigint[]) ORDER BY id FOR UPDATE', [idler]);
}
