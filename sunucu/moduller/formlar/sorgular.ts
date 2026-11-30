import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';

export interface SablonSatiri {
  id: number; kod: string; ad: string; kategori: string; durum: 'taslak' | 'yayinda' | 'arsiv'; yon: 'dikey' | 'yatay';
  dolduran_roller: number[]; onaylayan_roller: number[]; taslak: unknown; guncelleme: string | null; surum: number;
  rev_no: string | null; rev_tarihi: string | null;
}

const SABLON_SUTUNLARI = `s.id, s.kod, s.ad, s.kategori, s.durum, s.yon, s.dolduran_roller, s.onaylayan_roller, s.taslak,
  ${zamanMetni('s.guncelleme')} AS guncelleme, s.surum, r.rev_no, r.rev_tarihi::text AS rev_tarihi`;
const SON_REV = `LEFT JOIN LATERAL (SELECT rev_no, rev_tarihi FROM formlar_sablon_surumu WHERE sablon_id = s.id ORDER BY id DESC LIMIT 1) r ON true`;

export function sablonlar(db: Db, yalnizYayinda: boolean): Promise<SablonSatiri[]> {
  return db.sorgu<SablonSatiri>(
    `SELECT ${SABLON_SUTUNLARI} FROM formlar_sablon s ${SON_REV}
      WHERE NOT $1 OR s.durum = 'yayinda'
      ORDER BY s.kategori, s.kod, s.id`,
    [yalnizYayinda],
  );
}

export function sablon(db: Db, id: number): Promise<SablonSatiri | null> {
  return db.tek<SablonSatiri>(`SELECT ${SABLON_SUTUNLARI} FROM formlar_sablon s ${SON_REV} WHERE s.id = $1`, [id]);
}

export function sablonKilitle(db: Db, id: number): Promise<SablonSatiri | null> {
  return db.tek<SablonSatiri>(`SELECT ${SABLON_SUTUNLARI} FROM formlar_sablon s ${SON_REV} WHERE s.id = $1 FOR UPDATE OF s`, [id]);
}

export interface SablonBilgiSatiri {
  kod: string; ad: string; kategori: string; yon: 'dikey' | 'yatay'; dolduranRoller: readonly number[]; onaylayanRoller: readonly number[];
}

export async function sablonEkle(db: Db, b: SablonBilgiSatiri, kisiId: number): Promise<number> {
  const satir = await db.tek<{ id: number }>(
    `INSERT INTO formlar_sablon (kod, ad, kategori, yon, dolduran_roller, onaylayan_roller, olusturan_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [b.kod, b.ad, b.kategori, b.yon, b.dolduranRoller, b.onaylayanRoller, kisiId],
  );
  return (satir as { id: number }).id;
}

export function sablonGuncelle(db: Db, id: number, b: SablonBilgiSatiri, taslak: unknown, surum: number, kisiId: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE formlar_sablon SET kod = $2, ad = $3, kategori = $4, yon = $5, dolduran_roller = $6, onaylayan_roller = $7, taslak = $8::jsonb,
       guncelleyen_id = $9, guncelleme = now(), surum = surum + 1
      WHERE id = $1 AND surum = $10 RETURNING id`,
    [id, b.kod, b.ad, b.kategori, b.yon, b.dolduranRoller, b.onaylayanRoller, JSON.stringify(taslak), kisiId, surum],
  );
}

export function sablonDurumuYaz(db: Db, id: number, durum: 'yayinda' | 'arsiv', surum: number, kisiId: number): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `UPDATE formlar_sablon SET durum = $2, guncelleyen_id = $3, guncelleme = now(), surum = surum + 1 WHERE id = $1 AND surum = $4 RETURNING id`,
    [id, durum, kisiId, surum],
  );
}

export async function sablonVarMi(db: Db, id: number): Promise<boolean> {
  return (await db.tek('SELECT 1 AS var FROM formlar_sablon WHERE id = $1', [id])) !== null;
}

export function surumEkle(
  db: Db, s: { sablonId: number; revNo: string; revTarihi: string; kod: string; ad: string; yon: string; icerik: unknown }, kisiId: number,
): Promise<{ id: number } | null> {
  return db.tek<{ id: number }>(
    `INSERT INTO formlar_sablon_surumu (sablon_id, rev_no, rev_tarihi, kod, ad, yon, icerik, yayinlayan_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8) RETURNING id`,
    [s.sablonId, s.revNo, s.revTarihi, s.kod, s.ad, s.yon, JSON.stringify(s.icerik), kisiId],
  );
}

export interface RevizyonSatiri { id: number; rev_no: string; rev_tarihi: string; yayinlayan_id: number; zaman: string }
export function revizyonlar(db: Db, sablonId: number): Promise<RevizyonSatiri[]> {
  return db.sorgu<RevizyonSatiri>(
    `SELECT id, rev_no, rev_tarihi::text AS rev_tarihi, yayinlayan_id, ${zamanMetni('zaman')} AS zaman
       FROM formlar_sablon_surumu WHERE sablon_id = $1 ORDER BY id DESC`,
    [sablonId],
  );
}

export interface YayinSatiri {
  sablon_id: number; surum_id: number; kod: string; ad: string; kategori: string; yon: 'dikey' | 'yatay'; rev_no: string; rev_tarihi: string; icerik: unknown;
  durum: 'taslak' | 'yayinda' | 'arsiv';
}
export function sonYayin(db: Db, sablonId: number): Promise<YayinSatiri | null> {
  return db.tek<YayinSatiri>(
    `SELECT v.sablon_id, v.id AS surum_id, v.kod, v.ad, s.kategori, v.yon, v.rev_no, v.rev_tarihi::text AS rev_tarihi, v.icerik, s.durum
       FROM formlar_sablon_surumu v JOIN formlar_sablon s ON s.id = v.sablon_id
      WHERE v.sablon_id = $1 ORDER BY v.id DESC LIMIT 1`,
    [sablonId],
  );
}
