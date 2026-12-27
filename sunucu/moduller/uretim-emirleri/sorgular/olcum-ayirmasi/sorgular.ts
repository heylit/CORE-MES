import type { Db } from '#cekirdek/db.ts';
import type { KararGrubu } from '../emir/sorgular.ts';
import { ISO } from '../ortak/sorgular.ts';

// 4877 D3c: sınır dışı ölçüm yüzünden ayrılan parçanın sayım satırları. Ayırmanın kendisi kalite modülündedir; satır yalnız kimliğini taşır.
export interface AyrilabilirSayim extends KararGrubu { zaman: string; adet: number }

// Adımın sağlam satırları, eksileriyle. Geçmiş girişi işaretlidir: makinesi yoktur, anı üretim değil giriş anıdır.
export const adiminSaglamSatirlari = (db: Db, isEmriId: number): Promise<(AyrilabilirSayim & { gecmis: boolean })[]> =>
  db.sorgu(
    `SELECT is_emri_id AS "isEmriId", istasyon_id AS "istasyonId", kisi_id AS "kisiId", refakat_partisi_id AS "refakatPartisiId", makine_id AS "makineId",
            ${ISO('zaman')} AS zaman, adet, kaynak IS NOT DISTINCT FROM 'gecmis' AS gecmis
       FROM uretim_sayimi WHERE is_emri_id = $1 AND tur = 'saglam' ORDER BY zaman, id`, [isEmriId]);

// Kalitenin sağlam dediği ayrılmış parça, üretim anıyla: aynı balonun yeni sınır dışı ölçümü onu yeniden ayırmaz.
export const ayirmadanSaglamDenenler = (db: Db, isEmriId: number, makineId: number, ayirmaIdleri: readonly number[]): Promise<{ zaman: string; adet: number }[]> =>
  ayirmaIdleri.length === 0 ? Promise.resolve([]) : db.sorgu(
    `SELECT ${ISO('zaman')} AS zaman, sum(adet)::int AS adet FROM uretim_sayimi
      WHERE is_emri_id = $1 AND makine_id = $2 AND ayirma_id = ANY($3::int[]) AND tur = 'saglam' AND adet > 0 GROUP BY zaman ORDER BY zaman`, [isEmriId, makineId, ayirmaIdleri]);

// Parçanın üretildiği an, sayan, kart ve makine değişmez. Düşen satır kararın anını taşır (defter orada gösterir); bekleyen satır taşımaz,
// taşısaydı lotlar arasında nakledilmiş bekleyen sanılırdı.
export const ayirmaSatirlariEkle = (db: Db, emirId: number, g: KararGrubu, uretimAni: string, adet: number, ayirmaId: number, an: string, kisiId: number): Promise<unknown> =>
  db.sorgu(
    `INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, duzeltme, zaman, is_emri_id, refakat_partisi_id, makine_id, ayirma_id, karar_veren_kisi_id, karar_zamani)
     VALUES ($1, $2, $3, 'saglam', -$6::int, true, $5::timestamptz, $4, $7, $8, $9, $10, $11::timestamptz),
            ($1, $2, $3, 'karar_bekliyor', $6, true, $5::timestamptz, $4, $7, $8, $9, NULL, NULL)`,
    [emirId, g.kisiId, g.istasyonId, g.isEmriId, uretimAni, adet, g.refakatPartisiId, g.makineId, ayirmaId, kisiId, an]);

// Parça hatalı kaydına geçer: bekleyenden düşer, sağlama dönmez.
export const ayrilandanDus = (db: Db, emirId: number, g: KararGrubu, uretimAni: string, adet: number, ayirmaId: number, an: string, kisiId: number): Promise<unknown> =>
  db.sorgu(
    `INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, duzeltme, zaman, is_emri_id, refakat_partisi_id, makine_id, ayirma_id, karar_veren_kisi_id, karar_zamani)
     VALUES ($1, $2, $3, 'karar_bekliyor', -$6::int, true, $5::timestamptz, $4, $7, $8, $9, $10, $11::timestamptz)`,
    [emirId, g.kisiId, g.istasyonId, g.isEmriId, uretimAni, adet, g.refakatPartisiId, g.makineId, ayirmaId, kisiId, an]);

export interface AyrilanSatiri extends KararGrubu { emirId: number; zaman: string; adet: number }
export const ayrilanSatirlari = (db: Db, ayirmaId: number): Promise<AyrilanSatiri[]> =>
  db.sorgu(
    `SELECT emir_id AS "emirId", is_emri_id AS "isEmriId", istasyon_id AS "istasyonId", kisi_id AS "kisiId", refakat_partisi_id AS "refakatPartisiId", makine_id AS "makineId",
            ${ISO('zaman')} AS zaman, sum(adet)::int AS adet
       FROM uretim_sayimi WHERE ayirma_id = $1 AND tur = 'karar_bekliyor'
      GROUP BY emir_id, is_emri_id, istasyon_id, kisi_id, refakat_partisi_id, makine_id, zaman HAVING sum(adet) > 0 ORDER BY zaman, kisi_id, refakat_partisi_id`, [ayirmaId]);

// Kararı bekleyen bütün ayrılmışlar. sonradan: sayılırken doğrudan ayrılana yazılmış parça.
export const acikAyrilanlar = (db: Db): Promise<{ ayirmaId: number; adet: number; sonradan: number }[]> =>
  db.sorgu(
    `SELECT ayirma_id AS "ayirmaId", sum(adet)::int AS adet, COALESCE(sum(adet) FILTER (WHERE NOT duzeltme), 0)::int AS sonradan FROM uretim_sayimi
      WHERE ayirma_id IS NOT NULL AND tur = 'karar_bekliyor' GROUP BY ayirma_id HAVING sum(adet) > 0`);

// Kararı bekleyen ayrılmışı olan adımlar.
export const ayrilanliAdimlar = (db: Db): Promise<{ uretimEmriId: number; isEmriId: number }[]> =>
  db.sorgu(
    `SELECT emir_id AS "uretimEmriId", is_emri_id AS "isEmriId" FROM uretim_sayimi
      WHERE ayirma_id IS NOT NULL AND tur = 'karar_bekliyor' AND is_emri_id IS NOT NULL GROUP BY emir_id, is_emri_id HAVING sum(adet) > 0 ORDER BY is_emri_id`);

// Emrin adımlarında sağlam sayılmış makineler.
export const sayilanMakineler = (db: Db, emirId: number): Promise<{ isEmriId: number; makineId: number }[]> =>
  db.sorgu(
    `SELECT is_emri_id AS "isEmriId", makine_id AS "makineId" FROM uretim_sayimi
      WHERE emir_id = $1 AND tur = 'saglam' AND is_emri_id IS NOT NULL AND makine_id IS NOT NULL GROUP BY is_emri_id, makine_id HAVING sum(adet) > 0 ORDER BY is_emri_id, makine_id`, [emirId]);
