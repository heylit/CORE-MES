import type { Db } from '#cekirdek/db.ts';
import { ISO } from '../ortak/sorgular.ts';

export interface AdimSayimKaydi {
  id: string; tur: 'saglam' | 'hurda' | 'karar_bekliyor' | 'red' | 'hatali'; adet: number; duzeltme: boolean;
  kaynak: 'terminal' | 'smartes' | 'gecmis' | 'elle' | 'telafi' | null; kisiId: number; zaman: string;
}
// 4770: bir adımın toplamını oluşturan kayıtlar: sayım satırları (düzeltmeler eksi adetle) ve iptal edilmemiş hatalı parça kayıtları.
export function adimSayimKayitlari(db: Db, isEmriId: number): Promise<AdimSayimKaydi[]> {
  return db.sorgu<AdimSayimKaydi>(
    `SELECT b.id, b.tur, b.adet, b.duzeltme, b.kaynak, b.kisi_id AS "kisiId", ${ISO('b.an')} AS zaman FROM (
       SELECT 's' || s.id AS id, s.tur, s.adet, s.duzeltme, s.kaynak, COALESCE(s.karar_veren_kisi_id, s.kisi_id) AS kisi_id, COALESCE(s.karar_zamani, s.zaman) AS an
         FROM uretim_sayimi s WHERE s.is_emri_id = $1
       UNION ALL
       SELECT 'h' || h.id, 'hatali', h.adet, false, NULL, h.kisi_id, h.zaman FROM uretim_emirleri_hatali_kaydi h WHERE h.is_emri_id = $1 AND h.iptal_zamani IS NULL
     ) b ORDER BY b.an DESC, b.id DESC`,
    [isEmriId],
  );
}

// 4770: verilen emirlerin SmartES satırına bağlı adımları.
export async function smartesBagliAdimIdleri(db: Db, emirIdleri: readonly number[]): Promise<Set<number>> {
  if (emirIdleri.length === 0) return new Set();
  return new Set((await db.sorgu<{ id: number }>(
    `SELECT i.id FROM uretim_emirleri_is_emri i JOIN uretim_emri e ON e.id = i.uretim_emri_id
      WHERE i.uretim_emri_id = ANY($1::int[]) AND i.smartes_id IS NOT NULL AND e.smartes_sayimi IS DISTINCT FROM 'durdur'`, [[...emirIdleri]])).map((x) => x.id));
}

// 4770 D2: verilen adımların emirleri ve emirlerin üstleri; kilit sırası kimlik sırasıdır.
export function adimlarinEmirleri(db: Db, isEmriIdleri: readonly number[]): Promise<{ isEmriId: number; emirId: number; ustEmirId: number | null }[]> {
  return db.sorgu(
    `SELECT i.id AS "isEmriId", i.uretim_emri_id AS "emirId", e.ust_emir_id AS "ustEmirId"
       FROM uretim_emirleri_is_emri i JOIN uretim_emri e ON e.id = i.uretim_emri_id WHERE i.id = ANY($1::int[]) ORDER BY i.id`, [[...isEmriIdleri]]);
}
export async function emirleriSiraylaKilitle(db: Db, emirIdleri: readonly number[]): Promise<void> {
  if (emirIdleri.length > 0) await db.sorgu('SELECT id FROM uretim_emri WHERE id = ANY($1::int[]) ORDER BY id FOR UPDATE', [[...emirIdleri]]);
}

// Adımın azaltılabilecek asıl sayım satırları, en yeni önce; etkin adet son düzeltmeninkidir.
export interface AsilSayim {
  sayimId: number; tur: string; duzeltme: boolean; kaynak: string | null; isEmriId: number; kaliteAdimi: boolean; etkin: number; kisiId: number; zaman: string; refakatPartisiId: number | null;
}
export function adiminAsilSayimlari(db: Db, isEmriId: number, tur: 'saglam' | 'hurda'): Promise<AsilSayim[]> {
  return db.sorgu<AsilSayim>(
    `SELECT s.id AS "sayimId", s.tur, s.duzeltme, s.kaynak, s.is_emri_id AS "isEmriId", s.kisi_id AS "kisiId", ${ISO('s.zaman')} AS zaman, s.refakat_partisi_id AS "refakatPartisiId",
            EXISTS (SELECT 1 FROM uretim_emirleri_hatali_kaydi k WHERE k.kalite_is_emri_id = s.is_emri_id) AS "kaliteAdimi",
            COALESCE((SELECT CASE WHEN s.tur = 'hurda' THEN h.hurda_adet ELSE h.saglam_adet END FROM uretim_emirleri_elle_hareket h
                       WHERE h.duzeltilen_sayim_id = s.id ORDER BY h.id DESC LIMIT 1), s.adet) AS etkin
       FROM uretim_sayimi s WHERE s.is_emri_id = $1 AND s.tur = $2 AND NOT s.duzeltme AND s.adet > 0 ORDER BY s.zaman DESC, s.id DESC`,
    [isEmriId, tur]);
}
