import type { Db } from '#cekirdek/db.ts';
import type { BelgeDenetimiDuzenleKaydi, BelgeDenetimiSatiri } from '#paylasilan/sozlesme/belge-denetimleri.ts';

const SATIR = `
  SELECT id, belge, tur, son_gun AS "sonGun", ust_id AS "ustId", baslangic::text AS baslangic, bitis::text AS bitis, durum, kurulus, aciklama, sonuc,
         iptal_nedeni AS "iptalNedeni", surum
    FROM denetim_hazirlik_belge_denetimi`;

export const kayitlar = (db: Db): Promise<BelgeDenetimiSatiri[]> => db.sorgu<BelgeDenetimiSatiri>(`${SATIR} ORDER BY baslangic, id`);
export const kilitle = (db: Db, id: number): Promise<BelgeDenetimiSatiri | null> => db.tek<BelgeDenetimiSatiri>(`${SATIR} WHERE id = $1 FOR UPDATE`, [id]);
export const aktarilanKimlikler = async (db: Db): Promise<Map<string, number>> =>
  new Map((await db.sorgu<{ kimlik: string; id: number }>(
    'SELECT kaynak_kimligi AS kimlik, id FROM denetim_hazirlik_belge_denetimi WHERE kaynak_kimligi IS NOT NULL',
  )).map((k) => [k.kimlik, k.id]));

export type YeniKayit = Omit<BelgeDenetimiSatiri, 'id' | 'surum'> & { kaynakKimligi: string | null };
// Aynı kaynak kimliği ikinci kez yazılmaz (null döner): iki kişi aynı anda aktarırsa tarih tek kalır.
export async function ekle(db: Db, k: YeniKayit, kisiId: number): Promise<number | null> {
  const s = await db.tek<{ id: number }>(
    `INSERT INTO denetim_hazirlik_belge_denetimi
       (belge, tur, son_gun, ust_id, baslangic, bitis, durum, kurulus, aciklama, sonuc, iptal_nedeni, kaynak_kimligi, olusturan_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
     ON CONFLICT ON CONSTRAINT denetim_hazirlik_belge_denetimi_kaynak_tek DO NOTHING RETURNING id`,
    [k.belge, k.tur, k.sonGun, k.ustId, k.baslangic, k.bitis, k.durum, k.kurulus, k.aciklama, k.sonuc, k.iptalNedeni, k.kaynakKimligi, kisiId],
  );
  return s?.id ?? null;
}
export async function duzenle(db: Db, id: number, g: BelgeDenetimiDuzenleKaydi): Promise<void> {
  await db.sorgu(
    'UPDATE denetim_hazirlik_belge_denetimi SET tur = $2, baslangic = $3, bitis = $4, kurulus = $5, aciklama = $6, surum = surum + 1 WHERE id = $1',
    [id, g.tur, g.baslangic, g.bitis, g.kurulus, g.aciklama],
  );
}
export async function bagliSonGunleriKaydir(db: Db, ustId: number, gun: number): Promise<void> {
  await db.sorgu(
    `UPDATE denetim_hazirlik_belge_denetimi SET baslangic = baslangic + $2::int, bitis = bitis + $2::int, surum = surum + 1
      WHERE ust_id = $1 AND durum = 'planli'`, [ustId, gun],
  );
}
export async function durumYaz(db: Db, id: number, d: Pick<BelgeDenetimiSatiri, 'durum' | 'sonuc' | 'iptalNedeni'>): Promise<void> {
  await db.sorgu(
    'UPDATE denetim_hazirlik_belge_denetimi SET durum = $2, sonuc = $3, iptal_nedeni = $4, surum = surum + 1 WHERE id = $1', [id, d.durum, d.sonuc, d.iptalNedeni],
  );
}
export async function bagliSonGunleriIptalEt(db: Db, ustId: number, neden: string): Promise<void> {
  await db.sorgu(
    `UPDATE denetim_hazirlik_belge_denetimi SET durum = 'iptal', iptal_nedeni = $2, surum = surum + 1 WHERE ust_id = $1 AND durum = 'planli'`, [ustId, neden],
  );
}
