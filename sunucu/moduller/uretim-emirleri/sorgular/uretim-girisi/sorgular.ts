import type { Db } from '#cekirdek/db.ts';
import { ISO } from '../ortak/sorgular.ts';

export interface AdimSayimKaydi {
  id: string; tur: 'saglam' | 'hurda' | 'karar_bekliyor' | 'red' | 'hatali'; adet: number; duzeltme: boolean;
  kaynak: 'terminal' | 'smartes' | 'gecmis' | 'elle' | null; kisiId: number; zaman: string;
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
    'SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = ANY($1::int[]) AND smartes_id IS NOT NULL', [[...emirIdleri]])).map((x) => x.id));
}
