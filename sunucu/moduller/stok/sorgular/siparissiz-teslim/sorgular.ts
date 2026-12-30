import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';

// 5588 D2. Düzeltilen belge yerini düzeltene bırakır; iki sorgu da yalnız duran belgeyi okur.
const DURAN = 'NOT EXISTS (SELECT 1 FROM stok_mal_kabul d WHERE d.duzeltilen_id = m.id)';
export interface KabulSatiriHam { satirId: number; siparisSatirId: number | null; malKabulId: number; malKabulNo: string; zaman: string; malzemeId: number; miktar: string }
const ALANLAR = `s.id::int AS "satirId", s.siparis_satir_id AS "siparisSatirId", m.id AS "malKabulId", m.no AS "malKabulNo", ${zamanMetni('m.zaman')} AS zaman,
  s.malzeme_id AS "malzemeId", s.sayilan_miktar::text AS miktar FROM stok_mal_kabul_satiri s JOIN stok_mal_kabul m ON m.id = s.mal_kabul_id`;
export const siparissizKabulSatirlari = (db: Db, satirIdler: readonly number[]): Promise<KabulSatiriHam[]> => db.sorgu(
  `SELECT ${ALANLAR} WHERE s.id = ANY($1::bigint[]) AND s.siparis_satir_id IS NULL AND ${DURAN} ORDER BY m.zaman DESC, s.id DESC`, [[...satirIdler]]);
export const siparisliKabulSatirlari = (db: Db, siparisSatirIdler: readonly number[]): Promise<KabulSatiriHam[]> => db.sorgu(
  `SELECT ${ALANLAR} WHERE s.siparis_satir_id = ANY($1::int[]) AND ${DURAN} ORDER BY m.zaman, s.id`, [[...siparisSatirIdler]]);
