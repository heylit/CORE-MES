import type { Db } from '#cekirdek/db.ts';
import type { KayitEtiketSatiri } from '#paylasilan/sozlesme/denetim.ts';

// Denetim Kaydı'nda kaydın iç numarası yerine görünen numara ya da ad (4970); `ust`, açılacak kaydın kimliğidir.
// Firmanın adı değil kodu: adı görme yetkisi ayrıdır.
export const firmaEtiketleri = (db: Db, idler: readonly number[]): Promise<KayitEtiketSatiri[]> => db.sorgu<KayitEtiketSatiri>(
  `SELECT id, kod AS ad, id AS ust FROM musteri_tedarikci_firma WHERE id = ANY($1::int[])`, [idler],
);
export const adresEtiketleri = (db: Db, idler: readonly number[]): Promise<KayitEtiketSatiri[]> => db.sorgu<KayitEtiketSatiri>(
  `SELECT a.id, f.kod AS ad, f.id AS ust
     FROM musteri_tedarikci_adres a JOIN musteri_tedarikci_firma f ON f.id = a.firma_id WHERE a.id = ANY($1::int[])`, [idler],
);
