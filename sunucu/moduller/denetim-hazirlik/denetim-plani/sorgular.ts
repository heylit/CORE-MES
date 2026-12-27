import type { Db } from '#cekirdek/db.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { PlanSatiri } from './kurallar.ts';

// Plan onayının SQL'i. Onay ve kopyası yalnız eklenir; değişmezliği tetikleyicidedir (göç 4881 D4).

export const planYiliniKilitle = (db: Db, yil: number): Promise<void> => islemKilidiAl(db, 'denetim_hazirlik_plan_onayi', yil);

export interface PlanOnayi { yil: number; sira: number; onaylayanId: number; zaman: string; satirlar: PlanSatiri[] }
export const planOnaylari = (db: Db, yil: number | null): Promise<PlanOnayi[]> =>
  db.sorgu<PlanOnayi>(
    `SELECT o.plan_yili AS yil, o.sira, o.onaylayan_id AS "onaylayanId", ${zamanMetni('o.zaman')} AS zaman,
            (SELECT jsonb_agg(jsonb_build_object('denetimId', s.denetim_id, 'departmanNo', s.departman_no, 'bolum', s.departman_ad, 'listeId', s.liste_id,
                      'liste', s.liste_ad, 'denetciId', s.denetci_id, 'planTarihi', s.plan_tarihi::text) ORDER BY s.plan_tarihi, s.denetim_id)
               FROM denetim_hazirlik_plan_onayi_satiri s WHERE s.onay_id = o.id) AS satirlar
       FROM denetim_hazirlik_plan_onayi o WHERE $1::int IS NULL OR o.plan_yili = $1 ORDER BY o.plan_yili DESC, o.sira DESC`, [yil]);

export async function planOnayiEkle(db: Db, yil: number, sira: number, kisiId: number, satirlar: readonly PlanSatiri[]): Promise<void> {
  await db.sorgu(
    `WITH o AS (INSERT INTO denetim_hazirlik_plan_onayi (plan_yili, sira, onaylayan_id) VALUES ($1, $2, $3) RETURNING id)
     INSERT INTO denetim_hazirlik_plan_onayi_satiri (onay_id, denetim_id, departman_no, departman_ad, liste_id, liste_ad, denetci_id, plan_tarihi)
     SELECT o.id, s."denetimId", s."departmanNo", s.bolum, s."listeId", s.liste, s."denetciId", s."planTarihi"
       FROM o, jsonb_to_recordset($4::jsonb) AS s ("denetimId" int, "departmanNo" int, bolum text, "listeId" int, liste text, "denetciId" int, "planTarihi" date)`,
    [yil, sira, kisiId, JSON.stringify(satirlar)],
  );
}
