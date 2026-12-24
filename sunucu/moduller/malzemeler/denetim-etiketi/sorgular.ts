import type { Db } from '#cekirdek/db.ts';
import type { KayitEtiketSatiri } from '#paylasilan/sozlesme/denetim.ts';

// Denetim Kaydı'nda kaydın iç numarası yerine görünen numara ya da ad (4970); `ust`, açılacak kaydın kimliğidir.
export const malzemeNoEtiketleri = (db: Db, idler: readonly number[]): Promise<KayitEtiketSatiri[]> => db.sorgu<KayitEtiketSatiri>(
  `SELECT no AS id, coalesce(stok_kodu, kimlik) AS ad, kimlik AS ust FROM malzeme_katalog_karti WHERE no = ANY($1::int[])`, [idler],
);
export const malzemeKimlikEtiketleri = (db: Db, idler: readonly string[]): Promise<KayitEtiketSatiri[]> => db.sorgu<KayitEtiketSatiri>(
  `SELECT kimlik AS id, coalesce(stok_kodu, kimlik) AS ad, kimlik AS ust FROM malzeme_katalog_karti WHERE kimlik = ANY($1::text[])`, [idler],
);
export const alternatifSetiEtiketleri = (db: Db, idler: readonly number[]): Promise<KayitEtiketSatiri[]> => db.sorgu<KayitEtiketSatiri>(
  `SELECT id, ad, id AS ust FROM malzeme_alternatif_seti WHERE id = ANY($1::int[])`, [idler],
);
export const ortakAlternatifEtiketleri = (db: Db, idler: readonly number[]): Promise<KayitEtiketSatiri[]> => db.sorgu<KayitEtiketSatiri>(
  `SELECT id, ad, id AS ust FROM malzeme_ortak_alternatif_karti WHERE id = ANY($1::int[])`, [idler],
);
