import type { Db } from '#cekirdek/db.ts';
import { ISO } from '../sorgular/ortak/sorgular.ts';

// 4320: parçaya bağlı öğrenilen notları (uretim_emirleri_ders) ve "uygulanmalı" notun emirde geçildiği iz (uretim_emirleri_ders_onay).
export interface DersSatiri {
  id: number; malzemeNo: number; emirId: number | null; emirNo: string | null; opNo: number | null; kategori: string; metin: string;
  etki: string; revizyonKodu: string | null; yazanId: number; zaman: string;
}

const DERS = `d.id, d.malzeme_no AS "malzemeNo", d.emir_id AS "emirId", e.emir_no AS "emirNo", d.op_no AS "opNo", d.kategori, d.metin,
  d.etki, d.revizyon_kodu AS "revizyonKodu", d.yazan_id AS "yazanId", ${ISO('d.zaman')} AS zaman`;

// Kaldırılmamış notlar, yeniden eskiye.
export function parcaDersleri(db: Db, malzemeNo: number): Promise<DersSatiri[]> {
  return db.sorgu<DersSatiri>(
    `SELECT ${DERS} FROM uretim_emirleri_ders d LEFT JOIN uretim_emri e ON e.id = d.emir_id
     WHERE d.malzeme_no = $1 AND d.kaldiran_id IS NULL ORDER BY d.id DESC`,
    [malzemeNo],
  );
}
