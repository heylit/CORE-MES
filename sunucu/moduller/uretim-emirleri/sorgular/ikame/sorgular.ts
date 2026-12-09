import type { Db } from '#cekirdek/db.ts';
import { ISO } from '../ortak/sorgular.ts';

// 4280 D4: emirdeki ikamenin tam satırı (onay, miktar, set); emir ekranı ve geri alma okur.
export interface IkameSatiri {
  uretimEmriId: number; anaMalzemeNo: number; alternatifMalzemeNo: number; kaynak: string; kisiId: number; zaman: string;
  setId: number | null; kart: string | null; onayId: number | null; miktar: string | null;
}
const IKAME_SUTUNLARI = `k.uretim_emri_id AS "uretimEmriId", k.ana_malzeme_no AS "anaMalzemeNo", k.alternatif_malzeme_no AS "alternatifMalzemeNo",
  k.kaynak, k.kisi_id AS "kisiId", ${ISO('k.zaman')} AS zaman, k.alternatif_seti_id AS "setId", k.alternatif_karti AS kart, k.onay_id AS "onayId",
  k.miktar::text AS miktar`;
export function emrinIkameSatirlari(db: Db, uretimEmriId: number): Promise<IkameSatiri[]> {
  return db.sorgu<IkameSatiri>(`SELECT ${IKAME_SUTUNLARI} FROM uretim_emirleri_bilesen_ikamesi k WHERE k.uretim_emri_id = $1 ORDER BY k.ana_malzeme_no`, [uretimEmriId]);
}
// Onaya ya da sete dayanan bütün ikameler (iptal edilmiş emir hariç: malzeme kullanılmaz); kalan miktar bunlardan toplanır (Risk r1, r3).
export function dayananIkameler(db: Db, g: { onayIdleri: readonly number[]; setIdleri: readonly number[] }): Promise<IkameSatiri[]> {
  return db.sorgu<IkameSatiri>(
    `SELECT ${IKAME_SUTUNLARI} FROM uretim_emirleri_bilesen_ikamesi k JOIN uretim_emri e ON e.id = k.uretim_emri_id
      WHERE e.durum <> 'iptal' AND (k.onay_id = ANY($1::int[]) OR k.alternatif_seti_id = ANY($2::int[]))
      ORDER BY k.uretim_emri_id, k.ana_malzeme_no`, [[...g.onayIdleri], [...g.setIdleri]]);
}
// 4280 D6a iz: sete dayanan ikameler emir numarasıyla, yeniden eskiye (en çok 200; D6-V5). Kullanım dayananIkameler ile aynı satırlardan
// hesaplanır (Risk q1): iptal edilen emir sayılmaz, geri alınan ikame satırı silindiği için listede yoktur (denetim kaydı kalır).
export function setinIkameleri(db: Db, setId: number): Promise<(IkameSatiri & { emirNo: string })[]> {
  return db.sorgu<IkameSatiri & { emirNo: string }>(
    `SELECT ${IKAME_SUTUNLARI}, e.emir_no AS "emirNo" FROM uretim_emirleri_bilesen_ikamesi k JOIN uretim_emri e ON e.id = k.uretim_emri_id
      WHERE e.durum <> 'iptal' AND k.alternatif_seti_id = $1 ORDER BY k.zaman DESC, k.uretim_emri_id DESC LIMIT 200`, [setId]);
}
// Ana kartın bileşen olduğu iş emirlerinin operasyon tipleri (koşulun "üretim adımı" bağlamı; ad istasyonlar modülündedir).
export async function bilesenOperasyonTipleri(db: Db, uretimEmriId: number, malzemeNo: number): Promise<number[]> {
  return (await db.sorgu<{ id: number }>(
    `SELECT DISTINCT i.operasyon_tipi_id AS id FROM uretim_emirleri_is_emri i JOIN uretim_emirleri_is_emri_bileseni b ON b.is_emri_id = i.id
      WHERE i.uretim_emri_id = $1 AND b.malzeme_no = $2 ORDER BY 1`, [uretimEmriId, malzemeNo])).map((r) => r.id);
}
export async function kurumGunu(db: Db): Promise<string> {
  return (await db.tek<{ gun: string }>('SELECT current_date::text AS gun'))!.gun;
}
