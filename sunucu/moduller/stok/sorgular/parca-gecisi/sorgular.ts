import type { GecisHareketi, GecisLotu, GecisUcu } from '../../parca-gecisi-kurallar.ts';
import { binde } from '../../kurallar.ts';

// Uygulamanın Db'si de gece denetçisinin bağlantısı da okuyabilir.
export interface GecisOkuru { sorgu<T extends Record<string, unknown>>(metin: string, degerler?: unknown[]): Promise<T[]> }

type Satir = Omit<GecisHareketi, 'miktar' | 'kaynak' | 'hedef'> & { miktar: string; kaynak: GecisUcu | null; hedef: GecisUcu | null };

const UC = (konum: string, parti: string, statu: string, kalite: string): string => `CASE WHEN ${konum}.id IS NULL THEN NULL ELSE json_build_object(
    'konumId', ${konum}.id, 'konumTuru', ${konum}.tur, 'firmaYeri', ${konum}.firma_yeri OR ${konum}.tur = 'fason', 'istasyonId', ${konum}.istasyon_id,
    'partiId', ${parti}.id, 'lotId', ${parti}.refakat_partisi_id, 'statuId', h.${statu}, 'kalite', COALESCE(h.${kalite}, 'serbest')) END`;

// Her hareket iki ucunun hâliyle, yazılış sırasıyla. Açılış fişindeki hareketin akışı ve işlemi bilinmez, ikisi de boştur.
export async function gecisHareketleri(db: GecisOkuru): Promise<GecisHareketi[]> {
  const satirlar = await db.sorgu<Satir>(
    `SELECT h.id::float8 AS id, h.tur, h.malzeme_id AS "malzemeId", h.uretim_emri_id AS "uretimEmriId", h.miktar::text AS miktar, h.geri_alinan_id::float8 AS "geriAlinanId",
            f.akis, f.islem_kimligi::text AS "islemKimligi", ${UC('kk', 'kp', 'kaynak_statu_id', 'kaynak_kalite_durumu')} AS kaynak, ${UC('hk', 'hp', 'hedef_statu_id', 'hedef_kalite_durumu')} AS hedef
       FROM stok_hareketi h JOIN stok_hareket_fisi_satiri fs ON fs.hareket_id = h.id JOIN stok_hareket_fisi f ON f.id = fs.fis_id
       LEFT JOIN stok_konum kk ON kk.id = h.kaynak_konum_id LEFT JOIN stok_konum hk ON hk.id = h.hedef_konum_id
       LEFT JOIN stok_parti kp ON kp.id = h.parti_id LEFT JOIN stok_parti hp ON hp.id = COALESCE(h.hedef_parti_id, h.parti_id)
      ORDER BY h.id`);
  return satirlar.map((s) => ({ ...s, miktar: binde(s.miktar) }));
}

// Bölünen -H kaydını yeni lotlara bırakır; hatalı olduğu, ondan bölünenlerden okunur.
export async function gecisLotlari(db: GecisOkuru): Promise<Map<number, GecisLotu>> {
  const satirlar = await db.sorgu<{ id: number; hatali: boolean; ustler: number[]; bolunen: number | null }>(
    `SELECT r.id, r.hatali_kaydi_id IS NOT NULL OR EXISTS (SELECT 1 FROM stok_refakat_partisi y WHERE y.bolunen_refakat_partisi_id = r.id) AS hatali, r.bolunen_refakat_partisi_id AS bolunen,
            ARRAY(SELECT s.ust_refakat_partisi_id FROM stok_uretim_lotu_soyu s WHERE s.alt_refakat_partisi_id = r.id AND s.tur IN ('birlesme', 'bolme')) AS ustler
       FROM stok_refakat_partisi r`);
  return new Map(satirlar.map(({ id, ...l }) => [id, l]));
}
