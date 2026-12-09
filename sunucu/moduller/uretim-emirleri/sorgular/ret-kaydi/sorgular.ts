import type { Db } from '#cekirdek/db.ts';
import type { RetKaydiSatiri } from '../../ret-kaydi-kurallar.ts';

export async function retKaydiEkle(db: Db, s: RetKaydiSatiri): Promise<void> {
  await db.sorgu(
    `INSERT INTO uretim_emirleri_ret_kaydi (kisi_id, modul, yontem, yol, kod, neden, alan, kaynak, emir_id, is_emri_id, istasyon_id, makine_id, girilen)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb)`,
    [s.kisiId, s.modul, s.yontem, s.yol, s.kod, s.neden, s.alan, s.kaynak, s.emirId, s.isEmriId, s.istasyonId, s.makineId, s.girilen === null ? null : JSON.stringify(s.girilen)],
  );
}
