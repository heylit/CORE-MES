import type { Db } from '#cekirdek/db.ts';
import { SAYILAN } from '../olcum-cevabi/sorgular.ts';
import type { ParcaOlcumu, SirasizOlcum } from './kurallar.ts';

// Reddedilen lot ayıklanıp yeniden sunulunca numune baştan alınır: ölçümün turu, ölçüldüğü ana dek lotun kaç kez reddedildiğidir.
const TUR = (n: number): string => `(SELECT count(*)::int FROM unnest($${String(n)}::int[], $${String(n + 1)}::int[], $${String(n + 2)}::timestamptz[]) r(is_emri_id, parti, an)
          WHERE r.is_emri_id = o.is_emri_id AND r.parti IS NOT DISTINCT FROM o.parti AND r.an < o.zaman)`;
export interface LotReddi { isEmriId: number; parti: number | null; an: string }
const retDizileri = (retler: readonly LotReddi[]): unknown[] => [retler.map((r) => r.isEmriId), retler.map((r) => r.parti), retler.map((r) => r.an)];

// Hangi parçada yapıldığı yazılı ölçümlerin geçerli değeri. Son değeri "yanlış yazım" diye düşürülen ölçü ölçülmemiş sayılır, eskisi geçmez.
export function parcaOlcumleri(db: Db, isEmriIdleri: readonly number[], retler: readonly LotReddi[]): Promise<(ParcaOlcumu & { isEmriId: number; tur: number })[]> {
  return db.sorgu(
    `SELECT s."isEmriId", s.parti, s.sira, s."balonId", s.deger, s.nitel, s.tur FROM (
       SELECT DISTINCT ON (o.is_emri_id, o.parti, o.parca_sirasi, o.balon_id, t.tur) o.id, o.is_emri_id AS "isEmriId", o.parti, o.parca_sirasi AS sira,
              o.balon_id AS "balonId", o.deger::text AS deger, o.nitel, t.tur
         FROM kalite_merkezi_olcum o CROSS JOIN LATERAL (SELECT ${TUR(2)} AS tur) t WHERE o.is_emri_id = ANY($1::int[]) AND o.parca_sirasi IS NOT NULL
        ORDER BY o.is_emri_id, o.parti, o.parca_sirasi, o.balon_id, t.tur, o.zaman DESC, o.id DESC) s
      WHERE ${SAYILAN('s')}`,
    [isEmriIdleri, ...retDizileri(retler)],
  );
}
export function sirasizOlcumler(db: Db, isEmriIdleri: readonly number[], retler: readonly LotReddi[]): Promise<(SirasizOlcum & { isEmriId: number; tur: number })[]> {
  return db.sorgu(
    `SELECT o.is_emri_id AS "isEmriId", o.parti, o.balon_id AS "balonId", t.tur, count(*)::int AS adet
       FROM kalite_merkezi_olcum o CROSS JOIN LATERAL (SELECT ${TUR(2)} AS tur) t
      WHERE o.is_emri_id = ANY($1::int[]) AND o.parca_sirasi IS NULL AND ${SAYILAN('o')} GROUP BY o.is_emri_id, o.parti, o.balon_id, t.tur`,
    [isEmriIdleri, ...retDizileri(retler)],
  );
}

export interface ParcaOlcumuSatiri { id: number; balonId: number; deger: string | null; nitel: 'gecer' | 'gecmez' | null; uygun: boolean; kaynak: 'operator' | 'kalite' | 'cmm'; kisiId: number; zaman: string }
export function parcaninOlcumleri(db: Db, g: { isEmriId: number; parti: number | null; sira: number; tur: number; retler: readonly LotReddi[] }): Promise<ParcaOlcumuSatiri[]> {
  return db.sorgu(
    `SELECT o.id::int AS id, o.balon_id AS "balonId", o.deger::text AS deger, o.nitel, o.uygun, o.kaynak, o.kisi_id AS "kisiId", to_json(o.zaman) #>> '{}' AS zaman
       FROM kalite_merkezi_olcum o WHERE o.is_emri_id = $1 AND o.parti IS NOT DISTINCT FROM $2 AND o.parca_sirasi = $3 AND ${SAYILAN('o')} AND ${TUR(5)} = $4
      ORDER BY o.balon_id, o.zaman DESC, o.id DESC`,
    [g.isEmriId, g.parti, g.sira, g.tur, ...retDizileri(g.retler)],
  );
}

// yazildi: kararAni taşımayan eski kaydın ilk yazıldığı an; arşive alınan kaydın değişme anı kararın anı değildir.
export async function terminalLotKararlari(db: Db, uretimEmriIdleri: readonly number[]): Promise<Record<string, unknown>[]> {
  return (await db.sorgu<{ govde: Record<string, unknown>; yazildi: string }>(
    `SELECT b.govde, to_json(coalesce((SELECT min(g.yazildi) FROM kalite_merkezi_belge_gecmisi g WHERE g.koleksiyon = b.koleksiyon AND g.kimlik = b.kimlik), b.degisti)) #>> '{}' AS yazildi
       FROM kalite_merkezi_belge b WHERE b.koleksiyon = 'lot' AND b.govde->>'kaynak' = 'arkon' AND b.govde->>'uretimEmriId' = ANY($1::text[])`,
    [uretimEmriIdleri.map(String)],
  )).map((s) => ({ ...s.govde, yazildi: s.yazildi }));
}

export function resimKunyeleri(db: Db, resimIdleri: readonly number[]): Promise<{ id: number; ad: string; merkezBelgeId: number; ozet: string }[]> {
  return db.sorgu('SELECT id, ad, merkez_belge_id AS "merkezBelgeId", ozet FROM kalite_merkezi_resim WHERE id = ANY($1::int[]) ORDER BY id', [resimIdleri]);
}

export const adimdaOlcumVarMi = async (db: Db, isEmriId: number): Promise<boolean> =>
  (await db.tek<{ var: boolean }>(`SELECT EXISTS (SELECT 1 FROM kalite_merkezi_olcum o WHERE o.is_emri_id = $1 AND ${SAYILAN('o')}) AS var`, [isEmriId]))?.var === true;
