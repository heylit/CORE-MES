import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { KatmanBolumu, KatmanTuru } from '#paylasilan/sozlesme/belge-merkezi-katman.ts';

export interface KatmanSatiri {
  id: number;
  belgeId: number;
  revizyonId: number;
  ad: string;
  bolum: KatmanBolumu;
  tur: KatmanTuru;
  ogeler: unknown;
  acanKisiId: number;
  acildi: string;
  guncellendi: string | null;
  surum: number;
}

const SECIM = `k.id, k.belge_id AS "belgeId", k.revizyon_id AS "revizyonId", k.ad, k.bolum, k.tur, k.ogeler, k.acan_kisi_id AS "acanKisiId",
  ${zamanMetni('k.acildi')} AS acildi, ${zamanMetni('k.guncellendi')} AS guncellendi, k.surum`;

export function katmanlar(db: Db, belgeId: number, revizyonId: number): Promise<KatmanSatiri[]> {
  return db.sorgu<KatmanSatiri>(
    `SELECT ${SECIM} FROM belge_merkezi_katman k WHERE k.belge_id = $1 AND k.revizyon_id = $2 AND k.kaldirildi IS NULL ORDER BY k.id`,
    [belgeId, revizyonId],
  );
}

export function katman(db: Db, belgeId: number, katmanId: number): Promise<KatmanSatiri | null> {
  return db.tek<KatmanSatiri>(`SELECT ${SECIM} FROM belge_merkezi_katman k WHERE k.belge_id = $1 AND k.id = $2 AND k.kaldirildi IS NULL`, [belgeId, katmanId]);
}

export async function katmanEkle(
  db: Db, k: { belgeId: number; revizyonId: number; ad: string; bolum: KatmanBolumu; tur: KatmanTuru; ogeler: unknown; kisiId: number },
): Promise<number> {
  const satir = await db.tek<{ id: number }>(
    `INSERT INTO belge_merkezi_katman (belge_id, revizyon_id, ad, bolum, tur, ogeler, acan_kisi_id)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7) RETURNING id`,
    [k.belgeId, k.revizyonId, k.ad, k.bolum, k.tur, JSON.stringify(k.ogeler), k.kisiId],
  );
  if (satir === null) throw new Error('Katman eklenemedi');
  return satir.id;
}

export function katmanDegistir(
  db: Db, belgeId: number, katmanId: number, surum: number, g: { ad: string; ogeler: unknown; kisiId: number },
): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE belge_merkezi_katman SET ad = $4, ogeler = $5::jsonb, guncelleyen_kisi_id = $6, guncellendi = now(), surum = surum + 1
      WHERE belge_id = $1 AND id = $2 AND surum = $3 AND kaldirildi IS NULL RETURNING id`,
    [belgeId, katmanId, surum, g.ad, JSON.stringify(g.ogeler), g.kisiId],
  );
}

export function katmanKaldir(db: Db, belgeId: number, katmanId: number, surum: number, kisiId: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE belge_merkezi_katman SET kaldiran_kisi_id = $4, kaldirildi = now(), surum = surum + 1
      WHERE belge_id = $1 AND id = $2 AND surum = $3 AND kaldirildi IS NULL RETURNING id`,
    [belgeId, katmanId, surum, kisiId],
  );
}
