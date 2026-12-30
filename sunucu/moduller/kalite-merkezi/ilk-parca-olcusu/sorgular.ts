import type { Db } from '#cekirdek/db.ts';
import { DUSEN_ISARETI } from '../olcum-cevabi/sorgular.ts';
import type { IlkParcaOlcumu } from './kurallar.ts';

export interface BekleyenAdimAnahtari { uretimEmriId: number; isEmriId: number }

// Adımın dönemi, bekleyen parça kapatan son kararla başlar. Karar gördüğü son ölçümün kimliğini tutar; bu alandan önceki kararda sınır zamandır.
// Adımsız karar emrin bütün bekleyenini kapattığı için her adımın dönemini başlatır.
const DONEM = `FROM unnest($1::int[], $2::int[]) AS a(emir_id, is_emri_id)
  LEFT JOIN LATERAL (
    SELECT k.zaman, k.olcu_durumu IS NOT NULL AS kimlikli, coalesce(k.son_olcum_id, 0) AS son_olcum_id FROM kalite_merkezi_ilk_parca_karari k
     WHERE k.uretim_emri_id = a.emir_id AND (k.is_emri_id = a.is_emri_id OR k.is_emri_id IS NULL) AND (k.olcu_durumu IS NOT NULL OR k.adet > 0)
     ORDER BY k.id DESC LIMIT 1) d ON true`;
const donemde = (id: string, zaman: string) => `(d.zaman IS NULL OR CASE WHEN d.kimlikli THEN ${id} > d.son_olcum_id ELSE ${zaman} > d.zaman END)`;

// Balon, numune opu ve parça başına dönemin son ölçümü (başka adımın sıralı ölçümü gelmez: sıra adımın kendi sayımındadır); hangisinin sayılacağını kural seçer.
export function donemOlcumleri(db: Db, adimlar: readonly BekleyenAdimAnahtari[]): Promise<(IlkParcaOlcumu & { isEmriId: number })[]> {
  return db.sorgu(
    `SELECT DISTINCT ON (a.is_emri_id, o.balon_id, n.op_no, o.parca_sirasi, o.parti) a.is_emri_id AS "isEmriId", o.balon_id AS "balonId", o.id::int AS id, o.deger::text AS deger, o.nitel,
            n.op_no AS "numuneOpNo", o.parca_sirasi AS "parcaSirasi", o.parti, o.kisi_id AS "kisiId", to_json(o.zaman) #>> '{}' AS zaman, o.kaynak, ${DUSEN_ISARETI('o')}
       ${DONEM}
       JOIN kalite_merkezi_olcum o ON o.uretim_emri_id = a.emir_id AND ${donemde('o.id', 'o.zaman')}
        AND (o.parca_sirasi IS NULL OR o.is_emri_id IS NULL OR o.is_emri_id = a.is_emri_id)
       LEFT JOIN kalite_merkezi_numune n ON n.id = o.numune_id
      ORDER BY a.is_emri_id, o.balon_id, n.op_no, o.parca_sirasi, o.parti, o.id DESC`,
    [adimlar.map((a) => a.uretimEmriId), adimlar.map((a) => a.isEmriId)],
  );
}

// Dönemde istenmiş, karara bağlanmamış numunelerin balonları. Numunenin ölçüm kimliği yoktur; dönem karar zamanıyla kesilir.
export function donemNumuneleri(db: Db, adimlar: readonly BekleyenAdimAnahtari[]): Promise<{ isEmriId: number; opNo: number; balonlar: number[] }[]> {
  return db.sorgu(
    `SELECT a.is_emri_id AS "isEmriId", n.op_no AS "opNo", n.balonlar
       ${DONEM}
       JOIN kalite_merkezi_numune n ON n.uretim_emri_id = a.emir_id AND (d.zaman IS NULL OR n.istendi > d.zaman)
      WHERE NOT EXISTS (SELECT 1 FROM kalite_merkezi_numune_karari k WHERE k.numune_id = n.id)`,
    [adimlar.map((a) => a.uretimEmriId), adimlar.map((a) => a.isEmriId)],
  );
}

// Periyodik numunesi reddedilmiş emirler; kapıyı terminal modülü yalnız bunlarda okur.
export async function numunesiReddedilenEmirler(db: Db, uretimEmriIdleri: readonly number[]): Promise<Set<number>> {
  const satirlar = await db.sorgu<{ id: number }>(
    `SELECT DISTINCT n.uretim_emri_id AS id FROM kalite_merkezi_numune n JOIN kalite_merkezi_numune_karari k ON k.numune_id = n.id
      WHERE n.uretim_emri_id = ANY($1::int[]) AND k.karar = 'ret'`, [uretimEmriIdleri]);
  return new Set(satirlar.map((s) => s.id));
}

// Süzülmez: karar anında görülen son ölçümün kimliğidir, düşürülen ölçüm de kararın öncesinde kalır.
export async function emrinSonOlcumu(db: Db, uretimEmriId: number): Promise<number | null> {
  return (await db.tek<{ id: number | null }>('SELECT max(id)::int AS id FROM kalite_merkezi_olcum WHERE uretim_emri_id = $1', [uretimEmriId]))?.id ?? null;
}

export function etkinResimler(db: Db, malzemeNolari: readonly number[]): Promise<{ id: number; malzemeNo: number; merkezBelgeId: number; ozet: string; aktif: boolean }[]> {
  return db.sorgu(
    `SELECT id, malzeme_no AS "malzemeNo", merkez_belge_id AS "merkezBelgeId", ozet, aktif
       FROM kalite_merkezi_resim WHERE malzeme_no = ANY($1::int[]) AND aktif ORDER BY id`,
    [malzemeNolari],
  );
}
