import type { Db } from '#cekirdek/db.ts';
import type { KayitEtiketSatiri } from '#paylasilan/sozlesme/denetim.ts';

// Denetim Kaydı'nda kaydın iç numarası yerine görünen ad (5047).
export const aracEtiketleri = (db: Db, idler: readonly number[]): Promise<KayitEtiketSatiri[]> =>
  db.sorgu<KayitEtiketSatiri>('SELECT id, plaka AS ad FROM idari_isler_arac WHERE id = ANY($1::int[])', [idler]);
export const demirbasEtiketleri = (db: Db, idler: readonly number[]): Promise<KayitEtiketSatiri[]> =>
  db.sorgu<KayitEtiketSatiri>("SELECT id, coalesce(marka_model, seri_no) AS ad FROM idari_isler_demirbas WHERE id = ANY($1::int[]) AND coalesce(marka_model, seri_no) <> ''", [idler]);
export const kontrolEtiketleri = (db: Db, idler: readonly number[]): Promise<KayitEtiketSatiri[]> =>
  db.sorgu<KayitEtiketSatiri>('SELECT id, ad FROM idari_isler_kontrol WHERE id = ANY($1::int[])', [idler]);
