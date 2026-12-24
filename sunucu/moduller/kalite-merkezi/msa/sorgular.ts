import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { KayitIziHam } from '../../kisiler/disari.ts';

export interface CalismaSatiri {
  id: number; resimId: number; balonNo: number; alet: string | null; parcaSayisi: number; tekrarSayisi: number;
  operatorler: string[]; olcumler: (number | null)[][][]; surum: number; guncellendi: string;
}
const SECIM = `id, resim_id AS "resimId", balon_no AS "balonNo", alet, parca_sayisi AS "parcaSayisi", tekrar_sayisi AS "tekrarSayisi",
  operatorler, olcumler, surum, ${zamanMetni('guncellendi')} AS guncellendi`;

export function resimCalismalari(db: Db, resimId: number): Promise<CalismaSatiri[]> {
  return db.sorgu(`SELECT ${SECIM} FROM kalite_merkezi_msa_calismasi WHERE resim_id = $1 AND aktif ORDER BY balon_no, id`, [resimId]);
}

// Listenin "Açan / düzenleyen" sütunu (5047).
export function calismaIzleri(db: Db, resimId: number): Promise<(KayitIziHam & { id: number })[]> {
  return db.sorgu(
    `SELECT id, ekleyen_id AS "acanId", ${zamanMetni('eklendi')} AS acilis, guncelleyen_id AS "duzenleyenId", ${zamanMetni('guncellendi')} AS duzenleme
       FROM kalite_merkezi_msa_calismasi WHERE resim_id = $1 AND aktif`, [resimId]);
}

export function calisma(db: Db, id: number): Promise<CalismaSatiri | null> {
  return db.tek(`SELECT ${SECIM} FROM kalite_merkezi_msa_calismasi WHERE id = $1 AND aktif`, [id]);
}

export interface CalismaGirdisi {
  alet: string | null; parcaSayisi: number; tekrarSayisi: number; operatorler: readonly string[]; olcumler: readonly (readonly (readonly (number | null)[])[])[];
}

export async function calismaEkle(db: Db, resimId: number, balonNo: number, g: CalismaGirdisi, kisiId: number): Promise<number> {
  const r = await db.tek<{ id: number }>(
    `INSERT INTO kalite_merkezi_msa_calismasi (resim_id, balon_no, alet, parca_sayisi, tekrar_sayisi, operatorler, olcumler, ekleyen_id, guncelleyen_id)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $8) RETURNING id`,
    [resimId, balonNo, g.alet, g.parcaSayisi, g.tekrarSayisi, JSON.stringify(g.operatorler), JSON.stringify(g.olcumler), kisiId],
  );
  return r!.id;
}

// Sürüm eşleşirse yazar; arada değişmişse satır dönmez (409).
export async function calismaGuncelle(db: Db, id: number, surum: number, g: CalismaGirdisi, kisiId: number): Promise<boolean> {
  const r = await db.tek<{ id: number }>(
    `UPDATE kalite_merkezi_msa_calismasi SET alet = $3, parca_sayisi = $4, tekrar_sayisi = $5, operatorler = $6::jsonb, olcumler = $7::jsonb,
       surum = surum + 1, guncelleyen_id = $8, guncellendi = now()
     WHERE id = $1 AND aktif AND surum = $2 RETURNING id`,
    [id, surum, g.alet, g.parcaSayisi, g.tekrarSayisi, JSON.stringify(g.operatorler), JSON.stringify(g.olcumler), kisiId],
  );
  return r !== null;
}

export async function calismaKaldir(db: Db, id: number, surum: number, kisiId: number): Promise<boolean> {
  const r = await db.tek<{ id: number }>(
    `UPDATE kalite_merkezi_msa_calismasi SET aktif = false, surum = surum + 1, guncelleyen_id = $3, guncellendi = now()
     WHERE id = $1 AND aktif AND surum = $2 RETURNING id`,
    [id, surum, kisiId],
  );
  return r !== null;
}

// 4205 (APQP kanıtı): parçanın etkin resimlerindeki etkin çalışma sayısı ve son güncelleme; çalışma yoksa null.
export async function parcaMsaOzeti(db: Db, malzemeNo: number): Promise<{ calisma: number; son: string } | null> {
  const r = await db.tek<{ calisma: number; son: string | null }>(
    `SELECT count(*)::int AS calisma, ${zamanMetni('max(c.guncellendi)')} AS son
       FROM kalite_merkezi_msa_calismasi c JOIN kalite_merkezi_resim r ON r.id = c.resim_id
      WHERE r.malzeme_no = $1 AND r.aktif AND c.aktif`,
    [malzemeNo],
  );
  return r === null || r.calisma === 0 || r.son === null ? null : { calisma: r.calisma, son: r.son };
}
