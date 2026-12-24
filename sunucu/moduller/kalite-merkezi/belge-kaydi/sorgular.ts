import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { KmOlcumRaporu } from '#paylasilan/sozlesme/kalite-merkezi-belge-kaydi.ts';
import { DUSEN_ISARETI, SAYILAN } from '../olcum-cevabi/sorgular.ts';

export interface RaporResmi { id: number; ad: string; merkezBelgeId: number; ozet: string; aktif: boolean; olculdu: boolean }
export function emrinResimleri(db: Db, emirIdler: readonly number[], malzemeNo: number): Promise<RaporResmi[]> {
  return db.sorgu(
    `SELECT r.id, r.ad, r.merkez_belge_id AS "merkezBelgeId", r.ozet, r.aktif,
            EXISTS (SELECT 1 FROM kalite_merkezi_balon b JOIN kalite_merkezi_olcum o ON o.balon_id = b.id WHERE b.resim_id = r.id AND o.uretim_emri_id = ANY($1::int[])) AS olculdu
       FROM kalite_merkezi_resim r WHERE r.malzeme_no = $2 ORDER BY r.id`, [emirIdler, malzemeNo]);
}

export interface RaporOlcumu {
  balonId: number; kaldirildi: boolean; id: number; deger: string | null; nitel: 'gecer' | 'gecmez' | null; kisiId: number; zaman: string; aletId: number | null; dustu: boolean;
  adet: number; enAz: string | null; enCok: string | null; disi: number; yanlis: number;
}
// Balon başına emirlerin son ölçümü (düşürülme işaretiyle); sayılan ölçümlerinin adedi, aralığı ve balonun bugünkü sınırı dışında kalanları.
export function raporOlcumleri(db: Db, emirIdler: readonly number[]): Promise<RaporOlcumu[]> {
  return db.sorgu(
    `SELECT DISTINCT ON (o.balon_id) o.balon_id AS "balonId", NOT bl.aktif AS kaldirildi, o.id::int AS id, o.deger::text AS deger, o.nitel, o.kisi_id AS "kisiId", ${zamanMetni('o.zaman')} AS zaman,
            o.olcu_aleti_id AS "aletId", ${DUSEN_ISARETI('o')}, coalesce(t.adet, 0) AS adet, t.en_az::text AS "enAz", t.en_cok::text AS "enCok", coalesce(t.disi, 0) AS disi, s.toplam - coalesce(t.adet, 0) AS yanlis
       FROM kalite_merkezi_olcum o JOIN kalite_merkezi_balon bl ON bl.id = o.balon_id
       LEFT JOIN (SELECT o.balon_id, count(*)::int AS adet, min(o.deger) AS en_az, max(o.deger) AS en_cok,
                         (count(*) FILTER (WHERE o.nitel = 'gecmez' OR o.deger < b.alt OR o.deger > b.ust))::int AS disi
                    FROM kalite_merkezi_olcum o JOIN kalite_merkezi_balon b ON b.id = o.balon_id WHERE o.uretim_emri_id = ANY($1::int[]) AND ${SAYILAN('o')} GROUP BY o.balon_id) t ON t.balon_id = o.balon_id
       JOIN (SELECT balon_id, count(*)::int AS toplam FROM kalite_merkezi_olcum WHERE uretim_emri_id = ANY($1::int[]) GROUP BY balon_id) s ON s.balon_id = o.balon_id
      WHERE o.uretim_emri_id = ANY($1::int[]) ORDER BY o.balon_id, o.id DESC`, [emirIdler]);
}

export async function belgeNoVarMi(db: Db, no: string): Promise<boolean> {
  return (await db.tek('SELECT 1 FROM kalite_merkezi_cikan_belge WHERE no = $1', [no])) !== null;
}

export type BelgeTuru = 'olcum-raporu';
export interface CikanBelgeSatiri { id: number; no: string; kisiId: number; zaman: string; neden: string | null; bekleyen: string[] }
const BELGE = `id, no, kisi_id AS "kisiId", ${zamanMetni('zaman')} AS zaman, neden, bekleyen`;
export async function belgeEkle(
  db: Db, g: { tur: BelgeTuru; no: string; uretimEmriId: number; icerik: KmOlcumRaporu; pdfOzeti: string; bekleyen: readonly string[]; neden: string | null; kisiId: number },
): Promise<CikanBelgeSatiri> {
  return (await db.tek<CikanBelgeSatiri>(
    `INSERT INTO kalite_merkezi_cikan_belge (tur, no, uretim_emri_id, icerik, pdf_ozeti, bekleyen, neden, kisi_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING ${BELGE}`,
    [g.tur, g.no, g.uretimEmriId, JSON.stringify(g.icerik), g.pdfOzeti, JSON.stringify(g.bekleyen), g.neden, g.kisiId]))!;
}
export function emrinBelgeleri(db: Db, uretimEmriId: number, tur: BelgeTuru): Promise<CikanBelgeSatiri[]> {
  return db.sorgu(`SELECT ${BELGE} FROM kalite_merkezi_cikan_belge WHERE uretim_emri_id = $1 AND tur = $2 ORDER BY id DESC`, [uretimEmriId, tur]);
}
export const belgeOzeti = (db: Db, id: number): Promise<{ pdfOzeti: string } | null> =>
  db.tek('SELECT pdf_ozeti AS "pdfOzeti" FROM kalite_merkezi_cikan_belge WHERE id = $1', [id]);
