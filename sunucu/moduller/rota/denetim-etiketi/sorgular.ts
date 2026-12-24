import type { Db } from '#cekirdek/db.ts';
import type { KayitEtiketSatiri } from '#paylasilan/sozlesme/denetim.ts';

// Denetim Kaydı'nda kaydın iç numarası yerine görünen numara ya da ad (4970); `ust`, açılacak kaydın kimliğidir.
// `ust` malzeme numarasıdır: rota kendi ekranında malzemesiyle açılır, malzemenin kodunu malzemeler modülü verir.
export const rotaEtiketleri = (db: Db, idler: readonly number[]): Promise<KayitEtiketSatiri[]> => db.sorgu<KayitEtiketSatiri>(
  `SELECT id, ad, malzeme_id AS ust FROM rota_tanimi WHERE id = ANY($1::int[])`, [idler],
);
export const rotaRevizyonuEtiketleri = (db: Db, idler: readonly number[]): Promise<KayitEtiketSatiri[]> => db.sorgu<KayitEtiketSatiri>(
  `SELECT id, 'Rev ' || harf AS ad, malzeme_id AS ust FROM rota_revizyonu WHERE id = ANY($1::int[])`, [idler],
);
export const rotaAdimiEtiketleri = (db: Db, idler: readonly number[]): Promise<KayitEtiketSatiri[]> => db.sorgu<KayitEtiketSatiri>(
  `SELECT a.id, 'Rev ' || r.harf || ', OP ' || a.op_no AS ad, a.malzeme_id AS ust
     FROM rota_adimi a JOIN rota_revizyonu r ON r.id = a.revizyon_id WHERE a.id = ANY($1::int[])`, [idler],
);
