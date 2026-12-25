import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import { SAYILAN } from '../olcum-cevabi/sorgular.ts';

export interface YeterlilikSatiri { no: number; degerler: number[]; emirSayisi: number; ilk: string | null; son: string | null; toplam: number }

// Resmin etkin balonları ve her birinin son `sinir` sayısal ölçümü (eski önce). Ölçümü olmayan balon da gelir (boş dizi).
export function resimOlcumleri(db: Db, resimId: number, sinir: number): Promise<YeterlilikSatiri[]> {
  return db.sorgu(
    `SELECT b.no,
            COALESCE(array_agg(s.deger::float8 ORDER BY s.zaman, s.id) FILTER (WHERE s.id IS NOT NULL), '{}') AS degerler,
            count(DISTINCT s.uretim_emri_id)::int AS "emirSayisi",
            ${zamanMetni('min(s.zaman)')} AS ilk, ${zamanMetni('max(s.zaman)')} AS son,
            (SELECT count(*)::int FROM kalite_merkezi_olcum t WHERE t.balon_id = b.id AND t.deger IS NOT NULL AND ${SAYILAN('t')}) AS toplam
       FROM kalite_merkezi_balon b
       LEFT JOIN LATERAL (
         SELECT o.id, o.deger, o.zaman, o.uretim_emri_id FROM kalite_merkezi_olcum o
          WHERE o.balon_id = b.id AND o.deger IS NOT NULL AND ${SAYILAN('o')} ORDER BY o.zaman DESC, o.id DESC LIMIT $2
       ) s ON true
      WHERE b.resim_id = $1 AND b.aktif
      GROUP BY b.id, b.no ORDER BY b.no`,
    [resimId, sinir],
  );
}
