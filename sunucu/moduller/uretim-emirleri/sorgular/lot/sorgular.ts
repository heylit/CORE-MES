import type { Db } from '#cekirdek/db.ts';
import type { LotSayimi } from '../../lot-siniri-kurallar.ts';
import type { KararGrubu } from '../emir/sorgular.ts';

// 4620 D7a: üretim lotunun (stok refakat partisi) sağlam sayımı artıda kalan adımları; lot başına rota sırası en büyük olan.
// Emir dizini için emirler de verilir (sayım satırı emre göre dizinlidir).
export interface LotSonAdimiHam { refakatPartisiId: number; isEmriId: number; sira: number; opNo: number; ad: string }
export const lotlarinSonAdimi = (db: Db, emirler: readonly number[], refakatIdler: readonly number[]): Promise<LotSonAdimiHam[]> =>
  db.sorgu(`SELECT DISTINCT ON (s.refakat_partisi_id) s.refakat_partisi_id AS "refakatPartisiId", i.id AS "isEmriId", i.sira, i.op_no AS "opNo", i.ad
      FROM (SELECT refakat_partisi_id, is_emri_id FROM uretim_sayimi
             WHERE emir_id = ANY($1::int[]) AND refakat_partisi_id = ANY($2::int[]) AND tur = 'saglam' AND is_emri_id IS NOT NULL
             GROUP BY refakat_partisi_id, is_emri_id HAVING sum(adet) > 0) s
      JOIN uretim_emirleri_is_emri i ON i.id = s.is_emri_id
     ORDER BY s.refakat_partisi_id, i.sira DESC, i.op_no DESC`, [emirler, refakatIdler]);

// Lotların sağlam sayıldığı adımlar.
export const lotlarinSaglami = (db: Db, emirler: readonly number[], refakatIdler: readonly number[]): Promise<{ refakatPartisiId: number; isEmriId: number; opNo: number; saglam: number }[]> =>
  db.sorgu(`SELECT s.refakat_partisi_id AS "refakatPartisiId", i.id AS "isEmriId", i.op_no AS "opNo", sum(s.adet)::int AS saglam FROM uretim_sayimi s JOIN uretim_emirleri_is_emri i ON i.id = s.is_emri_id
     WHERE s.emir_id = ANY($1::int[]) AND s.refakat_partisi_id = ANY($2::int[]) AND s.tur = 'saglam'
     GROUP BY 1, i.id, i.op_no HAVING sum(s.adet) > 0`, [emirler, refakatIdler]);

// Adımın kart başına net sayımı. kararNakli: kalite kararında bu karta taşınmış bekleyen (lot-siniri.ts).
export const lotSayimlari = (db: Db, isEmriId: number): Promise<LotSayimi[]> =>
  db.sorgu<LotSayimi>(`SELECT refakat_partisi_id AS "lotId", COALESCE(sum(adet) FILTER (WHERE tur = 'saglam'), 0)::int AS saglam,
       COALESCE(sum(adet) FILTER (WHERE tur = 'karar_bekliyor' AND ayirma_id IS NULL), 0)::int AS "kararBekliyor",
       COALESCE(sum(adet) FILTER (WHERE tur = 'karar_bekliyor' AND ayirma_id IS NOT NULL), 0)::int AS ayrilan, COALESCE(sum(adet) FILTER (WHERE tur = 'hurda'), 0)::int AS hurda,
       COALESCE(sum(adet) FILTER (WHERE tur = 'karar_bekliyor' AND adet > 0 AND karar_zamani IS NOT NULL AND ayirma_id IS NULL), 0)::int AS "kararNakli"
     FROM uretim_sayimi WHERE is_emri_id = $1 GROUP BY refakat_partisi_id ORDER BY refakat_partisi_id`, [isEmriId]);

// Adımda sayım yazılmış kartlar, son sayılan en sonda.
export const sayilmaSirasi = async (db: Db, isEmriId: number, tur: 'saglam' | 'karar_bekliyor' | 'hurda'): Promise<number[]> =>
  (await db.sorgu<{ id: number }>(`SELECT refakat_partisi_id::int AS id FROM uretim_sayimi WHERE is_emri_id = $1 AND tur = $2 AND adet > 0 AND refakat_partisi_id IS NOT NULL
     GROUP BY 1 ORDER BY max(id)`, [isEmriId, tur])).map((x) => x.id);

// Kalite kararından önce bekleyenin karttan karta nakli: parçanın üretildiği an ve üreten değişmez, toplam değişmez.
export const kararNakliEkle = (db: Db, emirId: number, g: KararGrubu, hedefKart: number, uretimAni: string, adet: number, kararAni: string, kararVerenId: number): Promise<unknown> =>
  db.sorgu(`INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, duzeltme, zaman, is_emri_id, refakat_partisi_id, karar_veren_kisi_id, karar_zamani, makine_id)
     SELECT $1, $2, $3, 'karar_bekliyor', x.adet, true, $5::timestamptz, $4, x.kart, $8, $9::timestamptz, $10
       FROM (VALUES (-$6::int, $7::int), ($6::int, $11::int)) x (adet, kart)`,
    [emirId, g.kisiId, g.istasyonId, g.isEmriId, uretimAni, adet, g.refakatPartisiId, kararVerenId, kararAni, g.makineId, hedefKart]);

// Adımda lotlara yazılmış sağlam (5020).
export const adimdakiLotSayimlari = (db: Db, emirler: readonly number[], opNo: number): Promise<{ refakatPartisiId: number; saglam: number }[]> =>
  db.sorgu(`SELECT s.refakat_partisi_id AS "refakatPartisiId", sum(s.adet)::int AS saglam FROM uretim_sayimi s JOIN uretim_emirleri_is_emri i ON i.id = s.is_emri_id
     WHERE s.emir_id = ANY($1::int[]) AND i.op_no = $2 AND s.tur = 'saglam' AND s.refakat_partisi_id IS NOT NULL
     GROUP BY 1 HAVING sum(s.adet) > 0 ORDER BY 1`, [emirler, opNo]);
