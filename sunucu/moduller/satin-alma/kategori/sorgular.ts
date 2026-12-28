import type { Db } from '#cekirdek/db.ts';
import type { AlimKalemi } from '#paylasilan/sozlesme/finans.ts';
import type { KategoriYazimi } from '#paylasilan/sozlesme/satin-alma-kategori.ts';
import type { KategoriKurali } from './kurallar.ts';

export function kategoriKurallariOku(db: Db): Promise<KategoriKurali[]> {
  return db.sorgu(
    `SELECT k.on_kod AS "onKod", k.ad, k.eski_adlar AS "eskiAdlar", k.aciklama, k.tur, k.kapali, k.planlama_onayi AS "planlamaOnayi",
       k.sorumlu_kisi_id AS "sorumluKisiId", k.yedek_kisi_id AS "yedekKisiId", k.surum,
       coalesce((SELECT array_agg(r.rol_id ORDER BY r.rol_id) FROM satin_alma_kategori_rolu r WHERE r.on_kod = k.on_kod), '{}') AS "rolIdleri"
       FROM satin_alma_kategori_kurali k ORDER BY k.sira, k.ad`);
}

// Aynı anda iki ekleme ya da ad değişikliği birbirinin adını görmeden geçmesin (ad, eski adlarla da çakışmamalı).
export async function kategoriYazmaKilidi(db: Db): Promise<void> {
  await db.sorgu('LOCK TABLE satin_alma_kategori_kurali IN SHARE ROW EXCLUSIVE MODE');
}

const degerler = (g: KategoriYazimi) => [g.ad, g.aciklama, g.tur, g.kapali, g.planlamaOnayi, g.sorumluKisiId, g.yedekKisiId];
export async function kategoriEkle(db: Db, onKod: string, g: KategoriYazimi): Promise<void> {
  await db.sorgu(
    `INSERT INTO satin_alma_kategori_kurali (on_kod, ad, aciklama, tur, kapali, planlama_onayi, sorumlu_kisi_id, yedek_kisi_id, sira)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, (SELECT coalesce(max(sira), 0) + 1 FROM satin_alma_kategori_kurali))`, [onKod, ...degerler(g)]);
}
export function kategoriGuncelle(db: Db, onKod: string, surum: number, g: KategoriYazimi, eskiAdlar: readonly string[]): Promise<{ surum: number } | null> {
  return db.tek(
    `UPDATE satin_alma_kategori_kurali SET ad = $3, aciklama = $4, tur = $5, kapali = $6, planlama_onayi = $7, sorumlu_kisi_id = $8, yedek_kisi_id = $9,
       eski_adlar = $10, surum = surum + 1, guncelleme = now() WHERE on_kod = $1 AND surum = $2 RETURNING surum`, [onKod, surum, ...degerler(g), eskiAdlar]);
}
export async function kategoriRolleriniYaz(db: Db, onKod: string, rolIdleri: readonly number[]): Promise<void> {
  await db.sorgu('DELETE FROM satin_alma_kategori_rolu WHERE on_kod = $1 AND NOT (rol_id = ANY($2::int[]))', [onKod, rolIdleri]);
  await db.sorgu('INSERT INTO satin_alma_kategori_rolu (on_kod, rol_id) SELECT $1, unnest($2::int[]) ON CONFLICT DO NOTHING', [onKod, rolIdleri]);
}

// Bütçe kalemi kategori adları listesindedir (4947); kuralı olan kategorinin satırı ilk kalem seçilince açılır.
export async function butceKalemiYaz(db: Db, ad: string, kalem: AlimKalemi | null): Promise<void> {
  await db.sorgu(
    `INSERT INTO satin_alma_talep_kategorisi (ad, sira, butce_kalemi) VALUES ($1, (SELECT coalesce(max(sira), 0) + 1 FROM satin_alma_talep_kategorisi), $2)
     ON CONFLICT (ad) DO UPDATE SET butce_kalemi = EXCLUDED.butce_kalemi`, [ad, kalem]);
}
export async function kategoriAdiniBirak(db: Db, ad: string): Promise<void> {
  await db.sorgu('DELETE FROM satin_alma_talep_kategorisi WHERE ad = $1', [ad]);
}

// ---- Yeni talep görevinin defteri
export async function gorevYaz(db: Db, talepId: string, kisiId: number | null): Promise<void> {
  await db.sorgu('INSERT INTO satin_alma_talep_gorevi (talep_id, kisi_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [talepId, kisiId]);
}
export async function gorevAlanlari(db: Db, talepId: string): Promise<(number | null)[]> {
  return (await db.sorgu<{ kisiId: number | null }>('SELECT kisi_id AS "kisiId" FROM satin_alma_talep_gorevi WHERE talep_id = $1', [talepId])).map((x) => x.kisiId);
}
export async function gorevSil(db: Db, talepId: string): Promise<void> {
  await db.sorgu('DELETE FROM satin_alma_talep_gorevi WHERE talep_id = $1', [talepId]);
}
export function acikGorevler(db: Db): Promise<{ id: string; no: string; kategori: string | null; kisiler: (number | null)[] }[]> {
  return db.sorgu(
    `SELECT t.id, t.no, t.kategori, array_agg(g.kisi_id) AS kisiler
       FROM satin_alma_talep_gorevi g JOIN satin_alma_talep t ON t.id = g.talep_id WHERE t.durum = 'taslak' GROUP BY t.id, t.no, t.kategori ORDER BY t.no`);
}
