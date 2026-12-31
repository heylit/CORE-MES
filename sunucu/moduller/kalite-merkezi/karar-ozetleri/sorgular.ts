import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { KmGirisKarari } from '#paylasilan/sozlesme/kalite-merkezi.ts';

// Son giriş kontrolleri ve varsa tek kararları, en yeni üstte. Kontrol formunun gövdesi okunmaz: satır başına binlerce karakterdir.
export interface GirisSatiri {
  satirId: number; gkkNo: string | null; kabulMiktar: string | null; hataliMiktar: string | null; kisiId: number; zaman: string;
  karar: KmGirisKarari | null; ncrNo: string | null; kararKisiId: number | null; kararZaman: string | null;
}
export const sonGirisler = (db: Db, sinir: number): Promise<GirisSatiri[]> => db.sorgu(
  `SELECT g.mal_kabul_satiri_id::int AS "satirId", g.gkk_no AS "gkkNo", g.kabul_miktar::text AS "kabulMiktar", g.hatali_miktar::text AS "hataliMiktar", g.kisi_id AS "kisiId",
          ${zamanMetni('g.zaman')} AS zaman, k.karar, k.ncr_no AS "ncrNo", k.kisi_id AS "kararKisiId", ${zamanMetni('k.zaman')} AS "kararZaman"
     FROM (SELECT * FROM kalite_merkezi_giris_karari WHERE asama = 'gkk' ORDER BY zaman DESC, id DESC LIMIT $1) g
     LEFT JOIN kalite_merkezi_giris_karari k ON k.mal_kabul_satiri_id = g.mal_kabul_satiri_id AND k.asama = 'karar'
    ORDER BY g.zaman DESC, g.id DESC`, [sinir]);
