import type { Db } from '#cekirdek/db.ts';
import { TEK_GIDEN } from '../../sorgular.ts';

// 4760: devreye alma önizlemesinin SmartES okumaları; SmartES'e istek atılmaz.
export interface DevreyeAynaSatiri {
  isEmriId: number; uretilen: number | null;
  // Tabanı (açılıştan önceki adet) yazılmış, açılıştan sonraki geçmişi okunmuş ve son üretim sayımları aynadan sonra okunmuş mu.
  tabanli: boolean; gecmisBitti: boolean; gecmisHata: string | null; sayimGuncel: boolean;
}

// Sayım okuması aynanın o satırı okuduğu anı geçmediyse aynadaki adedin bir kısmı henüz sayım kaydı olarak gelmemiştir.
export async function devreyeAynasi(db: Db, isEmriIdleri: readonly number[]): Promise<DevreyeAynaSatiri[]> {
  if (isEmriIdleri.length === 0) return [];
  const r = await db.sorgu<Omit<DevreyeAynaSatiri, 'uretilen'> & { uretilen: string | null }>(
    `SELECT e.adim_id AS "isEmriId", sum(e.uretilen)::text AS uretilen, bool_and(e.taban_yazilan IS NOT NULL) AS tabanli, bool_and(e.gecmis_sayim_bitti IS NOT NULL) AS "gecmisBitti",
            max(e.gecmis_sayim_hata) AS "gecmisHata", COALESCE((SELECT o.son_bitis FROM smartes_okuma o WHERE o.kaynak = 'is-emri-durumu') >= max(e.son_okuma), false) AS "sayimGuncel"
       FROM smartes_is_emri e WHERE e.adim_id = ANY($1::int[]) AND e.durum = 'alindi' GROUP BY e.adim_id`, [[...isEmriIdleri]]);
  return r.map((x) => ({ ...x, uretilen: x.uretilen === null ? null : Number(x.uretilen) }));
}

// Adım başına yazılmayı bekleyen (karar ya da hata) ve reddedilmiş sağlam adet.
export async function devreyeBekleyenleri(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, { bekleyen: number; reddedilen: number }>> {
  if (isEmriIdleri.length === 0) return new Map();
  const r = await db.sorgu<{ id: number; bekleyen: number; reddedilen: number }>(
    `SELECT g.is_emri_id AS id, COALESCE(sum(o.adet) FILTER (WHERE o.durum IN ('bekliyor', 'hata')), 0)::int AS bekleyen,
            COALESCE(sum(o.adet) FILTER (WHERE o.durum = 'reddedildi'), 0)::int AS reddedilen
       FROM smartes_is_emri_durumu d JOIN smartes_adet_onayi o ON o.smartes_id = d.smartes_id AND o.tur = 'saglam' AND o.durum <> 'onaylandi'
       ${TEK_GIDEN}
      WHERE d.is_emri_no IN (SELECT e.smartes_no FROM smartes_is_emri e WHERE e.adim_id = ANY($1::int[])) AND g.is_emri_id = ANY($1::int[])
      GROUP BY g.is_emri_id`, [[...isEmriIdleri]]);
  return new Map(r.map((x) => [x.id, { bekleyen: x.bekleyen, reddedilen: x.reddedilen }]));
}
