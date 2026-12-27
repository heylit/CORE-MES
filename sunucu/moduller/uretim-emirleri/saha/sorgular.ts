import type { Db } from '#cekirdek/db.ts';
import { ISO, NULLU_ISO } from '../sorgular/ortak/sorgular.ts';

// Üretim > Canlı (5338): sahanın şu anki kaydı, toplu. Yetki ve kapsam denetlemez, çağıran denetler. Anlar pencereye kırpılmaz.

// Makinenin son kullanımı: açık olan, yoksa en son başlayan. Hiç kullanılmamış makine haritada yoktur.
export interface SonKullanim { makineId: number; baslama: string; bitis: string | null }
export async function makinelerinSonKullanimi(db: Db, makineIdleri: readonly number[]): Promise<Map<number, SonKullanim>> {
  if (makineIdleri.length === 0) return new Map();
  const satirlar = await db.sorgu<SonKullanim>(
    `SELECT m.id AS "makineId", ${ISO('k.baslama')} AS baslama, ${NULLU_ISO('k.bitis')} AS bitis
       FROM unnest($1::int[]) m (id)
       JOIN LATERAL (SELECT x.baslama, x.bitis FROM uretim_emirleri_makine_kullanimi x
                      WHERE x.makine_id = m.id ORDER BY x.baslama DESC, x.id DESC LIMIT 1) k ON true`,
    [[...new Set(makineIdleri)]],
  );
  return new Map(satirlar.map((s) => [s.makineId, s]));
}

// İşin son çalışması: açık kullanımları; açığı yoksa en son birlikte kapananlar. makineId null: makinesiz iş. kisiId: kullanımı açan.
export interface IsKullanimi { isEmriId: number; makineId: number | null; kisiId: number; baslama: string; bitis: string | null }
export async function islerinSonKullanimlari(db: Db, isEmriIdleri: readonly number[]): Promise<IsKullanimi[]> {
  if (isEmriIdleri.length === 0) return [];
  return db.sorgu<IsKullanimi>(
    `SELECT s.is_emri_id AS "isEmriId", s.makine_id AS "makineId", s.kisi_id AS "kisiId", ${ISO('s.baslama')} AS baslama, ${NULLU_ISO('s.bitis')} AS bitis
       FROM (SELECT k.*, rank() OVER (PARTITION BY k.is_emri_id ORDER BY COALESCE(k.bitis, 'infinity') DESC) AS sira
               FROM uretim_emirleri_makine_kullanimi k WHERE k.is_emri_id = ANY($1::int[])) s
      WHERE s.sira = 1
      ORDER BY s.is_emri_id, s.baslama, s.id`,
    [[...new Set(isEmriIdleri)]],
  );
}

// Kim hangi işte: bütün açık katılımlar (kişi verilen işlerin dışında da çalışıyor olabilir) ve verilen işlerden açık katılımı olmayanın en son
// kapananları. Adımsız eski emrin katılımı gelmez.
export interface IsKatilimi { isEmriId: number; kisiId: number; istasyonId: number; cikis: string | null; kapanis: 'duraklat' | 'ayril' | 'emir' | null }
export function islerinKatilimlari(db: Db, isEmriIdleri: readonly number[]): Promise<IsKatilimi[]> {
  return db.sorgu<IsKatilimi>(
    `SELECT k.is_emri_id AS "isEmriId", k.kisi_id AS "kisiId", k.istasyon_id AS "istasyonId", ${NULLU_ISO('k.cikis')} AS cikis, k.kapanis
       FROM uretim_emirleri_katilim k WHERE k.cikis IS NULL AND k.is_emri_id IS NOT NULL
     UNION
     SELECT s.is_emri_id, s.kisi_id, s.istasyon_id, ${ISO('s.cikis')}, s.kapanis
       FROM (SELECT k.*, rank() OVER (PARTITION BY k.is_emri_id ORDER BY COALESCE(k.cikis, 'infinity') DESC) AS sira
               FROM uretim_emirleri_katilim k WHERE k.is_emri_id = ANY($1::int[])) s
      WHERE s.sira = 1 AND s.cikis IS NOT NULL
      ORDER BY 1, 2`,
    [[...new Set(isEmriIdleri)]],
  );
}

// Açık işin son geçerli sayımı (sağlam, hurda ya da hatalı ayırma); hiç yoksa satır yoktur. Kalite kararının nakil satırı ve geçmiş giriş sayım
// değildir. Geri alınan adet kendinden önceki sayımlara en yeniden geriye düşer: yürüyen bakiye, satırdan sonra satırın öncesindeki
// bakiyeye inmediyse sayımdan en az bir parça duruyordur. Hurdanın geri alınması sağlamı düşürmez.
// bolunmus: aynı anda birden çok makinede süren işler; onlarda sayım makinenindir, ötekilerde işindir ve makineId null gelir.
export interface SonSayim { isEmriId: number; makineId: number | null; zaman: string }
export async function sonGecerliSayimlar(db: Db, isEmriIdleri: readonly number[], bolunmus: readonly number[]): Promise<SonSayim[]> {
  if (isEmriIdleri.length === 0) return [];
  return db.sorgu<SonSayim>(
    `WITH satir AS (
       SELECT s.id, s.is_emri_id, CASE WHEN s.is_emri_id = ANY($2::int[]) THEN s.makine_id END AS makine_id, s.tur = 'hurda' AS hurda, s.adet, s.zaman
         FROM uretim_sayimi s
        WHERE s.is_emri_id = ANY($1::int[]) AND s.kaynak IS DISTINCT FROM 'gecmis' AND s.karar_zamani IS NULL AND s.karar_veren_kisi_id IS NULL
     ), bakiyeli AS (
       SELECT *, sum(adet) OVER (PARTITION BY is_emri_id, makine_id, hurda ORDER BY zaman, id) AS bakiye FROM satir
     ), dipli AS (
       SELECT *, min(bakiye) OVER (PARTITION BY is_emri_id, makine_id, hurda ORDER BY zaman DESC, id DESC) AS dip FROM bakiyeli
     )
     SELECT g.is_emri_id AS "isEmriId", g.makine_id AS "makineId", ${ISO('max(g.zaman)')} AS zaman
       FROM (SELECT is_emri_id, makine_id, zaman FROM dipli WHERE adet > 0 AND dip > bakiye - adet
             UNION ALL
             SELECT h.is_emri_id, CASE WHEN h.is_emri_id = ANY($2::int[]) THEN h.makine_id END, h.zaman
               FROM uretim_emirleri_hatali_kaydi h WHERE h.is_emri_id = ANY($1::int[]) AND h.iptal_zamani IS NULL) g
      GROUP BY g.is_emri_id, g.makine_id ORDER BY g.is_emri_id, g.makine_id`,
    [[...new Set(isEmriIdleri)], [...new Set(bolunmus)]],
  );
}
