import type { Db } from '#cekirdek/db.ts';
import { TEK_GIDEN } from '../../sorgular.ts';

// 4850: bağı koparılan emrin SmartES satırları. Satır alınmamış olur ve aynı işlemde yeni emre bağlanır; açılış adedi kopma anındaki adettir.
// Senkron açılışından sonraki geçmiş okunmuş sayılır: hepsi bu adettedir.
export const aynayiBirak = async (db: Db, tabanlar: ReadonlyMap<number, number>, zaman: Date): Promise<number> => (await db.sorgu(
  `UPDATE smartes_is_emri e SET durum = 'bekliyor', adim_id = NULL, eksikler = '{}', taban_uretilen = x.taban, taban_yazilan = NULL, taban_ani = $3, gecmis_sayim_bitti = $3, gecmis_sayim_hata = NULL
     FROM unnest($1::bigint[], $2::int[]) AS x(smartes_id, taban) WHERE e.smartes_id = x.smartes_id AND e.durum = 'alindi' RETURNING e.smartes_id`,
  [[...tabanlar.keys()], [...tabanlar.values()], zaman])).length;

// Adımların SmartES'te bitmemiş, hareketi başlamış satırları; aynı tezgâhta en yenisi.
export const surenSatirlar = async (db: Db, adimIdleri: readonly number[]): Promise<number[]> => (await db.sorgu<{ id: string }>(
  `SELECT DISTINCT ON (g.is_emri_id, d.makine_kodu) d.smartes_id::text AS id FROM smartes_is_emri_durumu d ${TEK_GIDEN}
    WHERE d.is_emri_no IN (SELECT e.smartes_no FROM smartes_is_emri e WHERE e.adim_id = ANY($1::int[])) AND g.is_emri_id = ANY($1::int[]) AND d.bitis IS NULL AND d.bitti IS NOT TRUE
      AND (SELECT h.tur FROM smartes_hareket h WHERE h.smartes_id = d.smartes_id AND h.tur <> 'zaman-degisti' ORDER BY h.sira DESC LIMIT 1) <> 'bitir'
    ORDER BY g.is_emri_id, d.makine_kodu, d.baslangic DESC NULLS LAST, d.smartes_id DESC`, [[...adimIdleri]])).map((x) => Number(x.id));
// SmartES süren işi yeniden başlatmaz: yeni emirde işi, kopma anındaki hâliyle (çalışıyor, hazırlıkta, duruşta) başlatan hareket sıraya girer.
export const surenleriYenidenBaslat = (db: Db, smartesIdleri: readonly number[], zaman: Date): Promise<unknown> => db.sorgu(
  `INSERT INTO smartes_hareket (smartes_id, sira, tur, an, aktivite, aktivite_adi, smartes_kullanici, smartes_kullanici_adi, durum, olusma)
   SELECT h.smartes_id, (SELECT max(m.sira) FROM smartes_hareket m WHERE m.smartes_id = h.smartes_id) + y.ek, y.tur, $2, h.aktivite, CASE WHEN y.tur = 'durdur' THEN h.aktivite_adi END,
          h.smartes_kullanici, h.smartes_kullanici_adi, 'bekliyor', $2
     FROM unnest($1::bigint[]) AS i(id)
     CROSS JOIN LATERAL (SELECT * FROM smartes_hareket x WHERE x.smartes_id = i.id AND x.tur <> 'zaman-degisti' ORDER BY x.sira DESC LIMIT 1) h
     CROSS JOIN LATERAL (SELECT 1 AS ek, CASE WHEN h.tur = 'ayar' THEN 'ayar' ELSE 'baslat' END AS tur UNION ALL SELECT 2, h.tur WHERE h.tur IN ('duraklat', 'durdur')) y`,
  [[...smartesIdleri], zaman]);

export const bagliSatirlar = async (db: Db, adimIdleri: readonly number[]): Promise<{ smartesId: number; isEmriId: number }[]> => (await db.sorgu<{ id: string; adim: number }>(
  `SELECT smartes_id::text AS id, adim_id AS adim FROM smartes_is_emri WHERE adim_id = ANY($1::int[]) AND durum = 'alindi' ORDER BY smartes_id`, [[...adimIdleri]])).map((x) => ({ smartesId: Number(x.id), isEmriId: x.adim }));
