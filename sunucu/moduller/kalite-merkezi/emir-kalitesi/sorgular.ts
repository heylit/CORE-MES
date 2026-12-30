import type { Db } from '#cekirdek/db.ts';
import { SAYILAN } from '../olcum-cevabi/sorgular.ts';
import type { ParcaOlcumu, SirasizOlcum } from './kurallar.ts';

// Hangi parçada yapıldığı yazılı ölçümlerin geçerli değeri. Son değeri "yanlış yazım" diye düşürülen ölçü ölçülmemiş sayılır, eskisi geçmez.
export function parcaOlcumleri(db: Db, isEmriIdleri: readonly number[]): Promise<(ParcaOlcumu & { isEmriId: number })[]> {
  return db.sorgu(
    `SELECT s."isEmriId", s.parti, s.sira, s."balonId", s.deger, s.nitel FROM (
       SELECT DISTINCT ON (o.is_emri_id, o.parti, o.parca_sirasi, o.balon_id) o.id, o.is_emri_id AS "isEmriId", o.parti, o.parca_sirasi AS sira,
              o.balon_id AS "balonId", o.deger::text AS deger, o.nitel
         FROM kalite_merkezi_olcum o WHERE o.is_emri_id = ANY($1::int[]) AND o.parca_sirasi IS NOT NULL
        ORDER BY o.is_emri_id, o.parti, o.parca_sirasi, o.balon_id, o.zaman DESC, o.id DESC) s
      WHERE ${SAYILAN('s')}`,
    [isEmriIdleri],
  );
}
export function sirasizOlcumler(db: Db, isEmriIdleri: readonly number[]): Promise<(SirasizOlcum & { isEmriId: number })[]> {
  return db.sorgu(
    `SELECT o.is_emri_id AS "isEmriId", o.parti, o.balon_id AS "balonId", count(*)::int AS adet FROM kalite_merkezi_olcum o
      WHERE o.is_emri_id = ANY($1::int[]) AND o.parca_sirasi IS NULL AND ${SAYILAN('o')} GROUP BY o.is_emri_id, o.parti, o.balon_id`,
    [isEmriIdleri],
  );
}

export interface ParcaOlcumuSatiri { id: number; balonId: number; deger: string | null; nitel: 'gecer' | 'gecmez' | null; uygun: boolean; kaynak: 'operator' | 'kalite' | 'cmm'; kisiId: number; zaman: string }
export function parcaninOlcumleri(db: Db, g: { isEmriId: number; parti: number | null; sira: number }): Promise<ParcaOlcumuSatiri[]> {
  return db.sorgu(
    `SELECT o.id::int AS id, o.balon_id AS "balonId", o.deger::text AS deger, o.nitel, o.uygun, o.kaynak, o.kisi_id AS "kisiId", to_json(o.zaman) #>> '{}' AS zaman
       FROM kalite_merkezi_olcum o WHERE o.is_emri_id = $1 AND o.parti IS NOT DISTINCT FROM $2 AND o.parca_sirasi = $3 AND ${SAYILAN('o')}
      ORDER BY o.balon_id, o.zaman DESC, o.id DESC`,
    [g.isEmriId, g.parti, g.sira],
  );
}

export async function terminalLotKararlari(db: Db, uretimEmriIdleri: readonly number[]): Promise<Record<string, unknown>[]> {
  return (await db.sorgu<{ govde: Record<string, unknown> }>(
    `SELECT govde FROM kalite_merkezi_belge WHERE koleksiyon = 'lot' AND govde->>'kaynak' = 'arkon' AND govde->>'uretimEmriId' = ANY($1::text[])`,
    [uretimEmriIdleri.map(String)],
  )).map((s) => s.govde);
}

export function resimKunyeleri(db: Db, resimIdleri: readonly number[]): Promise<{ id: number; ad: string; merkezBelgeId: number; ozet: string }[]> {
  return db.sorgu('SELECT id, ad, merkez_belge_id AS "merkezBelgeId", ozet FROM kalite_merkezi_resim WHERE id = ANY($1::int[]) ORDER BY id', [resimIdleri]);
}
