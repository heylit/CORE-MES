import type { Db } from '#cekirdek/db.ts';
import { ISO, NULLU_ISO } from '../ortak/sorgular.ts';

// 4248 E1: web'den saatle girilen üretimin ve düzeltmesinin defteri. Sayım ve çalışma olağan komutlarla yazılır; burada yalnız iz.

export interface ElleHareketSatiri {
  id: number;
  uretimEmriId: number;
  isEmriId: number;
  tur: 'uretim' | 'duzeltme';
  baslangic: string | null;
  bitis: string | null;
  saglamAdet: number;
  hurdaAdet: number;
  hurdaNedeniId: number | null;
  operatorId: number;
  makineId: number | null;
  neden: string | null;
  duzeltilenId: number | null;
  duzeltilenSayimId: number | null;
  girenId: number;
  zaman: string;
}

const SATIR = `h.id, h.uretim_emri_id AS "uretimEmriId", h.is_emri_id AS "isEmriId", h.tur, ${ISO('h.baslangic')} AS baslangic, ${ISO('h.bitis')} AS bitis,
  h.saglam_adet AS "saglamAdet", h.hurda_adet AS "hurdaAdet", h.hurda_nedeni_id AS "hurdaNedeniId", h.operator_id AS "operatorId",
  h.makine_id AS "makineId", h.neden, h.duzeltilen_id AS "duzeltilenId", h.duzeltilen_sayim_id AS "duzeltilenSayimId", h.giren_id AS "girenId", ${ISO('h.zaman')} AS zaman`;

// Kilitli okur: aynı girişin iki düzeltmesi sırayla yazılır (ikinci, birincinin adetlerinden fark alır).
export function hareketBul(db: Db, id: number): Promise<ElleHareketSatiri | null> {
  return db.tek(`SELECT ${SATIR} FROM uretim_emirleri_elle_hareket h WHERE h.id = $1 FOR UPDATE`, [id]);
}

// Girişin şu anki adetleri: son düzeltmesi varsa onunki, yoksa girişin kendisi.
export function sonDuzeltme(db: Db, girisId: number): Promise<ElleHareketSatiri | null> {
  return db.tek(
    `SELECT ${SATIR} FROM uretim_emirleri_elle_hareket h WHERE h.duzeltilen_id = $1 ORDER BY h.id DESC LIMIT 1`,
    [girisId],
  );
}

export interface ElleHareketYazisi {
  uretimEmriId: number; isEmriId: number; tur: 'uretim' | 'duzeltme'; baslangic: string | null; bitis: string | null;
  saglamAdet: number; hurdaAdet: number; hurdaNedeniId: number | null; operatorId: number; makineId: number | null;
  neden: string | null; duzeltilenId: number | null; duzeltilenSayimId?: number | null; girenId: number;
  // 4275: yalnız tarihli girdi (saatli olan baslangic/bitis'te), sayımın yazıldığı an ve öne çekilen eski başlama.
  baslangicGun?: string | null; bitisGun?: string | null; kayitAni?: string | null; oneCekilen?: string | null;
}

export async function hareketEkle(db: Db, y: ElleHareketYazisi): Promise<number> {
  const satir = await db.tek<{ id: number }>(
    `INSERT INTO uretim_emirleri_elle_hareket
       (uretim_emri_id, is_emri_id, tur, baslangic, bitis, saglam_adet, hurda_adet, hurda_nedeni_id, operator_id, makine_id, neden, duzeltilen_id, giren_id,
        duzeltilen_sayim_id, baslangic_gun, bitis_gun, kayit_ani, one_cekilen)
     VALUES ($1, $2, $3, $4::timestamptz, $5::timestamptz, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15::date, $16::date, $17::timestamptz, $18::timestamptz) RETURNING id`,
    [y.uretimEmriId, y.isEmriId, y.tur, y.baslangic, y.bitis, y.saglamAdet, y.hurdaAdet, y.hurdaNedeniId, y.operatorId, y.makineId, y.neden, y.duzeltilenId, y.girenId,
      y.duzeltilenSayimId ?? null, y.baslangicGun ?? null, y.bitisGun ?? null, y.kayitAni ?? null, y.oneCekilen ?? null],
  );
  if (satir === null) throw new Error('Elle hareket yazılamadı.');
  return satir.id;
}

// E1b: düzeltilecek sayım satırı. kaliteAdimi: satır hatalı parça kararının kalite adımında (Kalite Merkezi kararıdır, burada düzeltilmez).
export interface DuzeltilecekSayim {
  id: number; emirId: number; isEmriId: number | null; istasyonId: number; kisiId: number; makineId: number | null;
  refakatPartisiId: number | null; tur: string; adet: number; hurdaNedeniId: number | null; duzeltme: boolean; kaynak: string | null;
  kaliteAdimi: boolean; zaman: string;
}

export function duzeltilecekSayim(db: Db, sayimId: number): Promise<DuzeltilecekSayim | null> {
  return db.tek(
    `SELECT s.id, s.emir_id AS "emirId", s.is_emri_id AS "isEmriId", s.istasyon_id AS "istasyonId", s.kisi_id AS "kisiId",
            s.makine_id AS "makineId", s.refakat_partisi_id AS "refakatPartisiId", s.tur, s.adet, s.hurda_nedeni_id AS "hurdaNedeniId",
            s.duzeltme, s.kaynak, ${ISO('s.zaman')} AS zaman,
            EXISTS (SELECT 1 FROM uretim_emirleri_hatali_kaydi k WHERE k.kalite_is_emri_id = s.is_emri_id) AS "kaliteAdimi"
       FROM uretim_sayimi s WHERE s.id = $1`,
    [sayimId],
  );
}

// 5007: emirlerin sayımı duran adımları (düzeltmeler düşülmüş). smartes ve gecmis: adedin buradan düzeltilmeyen kısmı.
export const sayilmisAdimlar = (db: Db, emirler: readonly number[]): Promise<{ uretimEmriId: number; isEmriId: number; adet: number; smartes: number; gecmis: number; kaliteAdimi: boolean }[]> =>
  db.sorgu(
    `SELECT s.emir_id AS "uretimEmriId", s.is_emri_id AS "isEmriId", sum(s.adet)::int AS adet,
            COALESCE(sum(s.adet) FILTER (WHERE s.kaynak IN ('smartes', 'telafi')), 0)::int AS smartes, COALESCE(sum(s.adet) FILTER (WHERE s.kaynak = 'gecmis'), 0)::int AS gecmis,
            EXISTS (SELECT 1 FROM uretim_emirleri_hatali_kaydi k WHERE k.kalite_is_emri_id = s.is_emri_id) AS "kaliteAdimi"
       FROM uretim_sayimi s WHERE s.emir_id = ANY($1::int[]) AND s.is_emri_id IS NOT NULL GROUP BY s.emir_id, s.is_emri_id HAVING sum(s.adet) > 0`, [[...emirler]]);

// Sayımın etkin adedi ve hurda nedeni: son düzeltmesi varsa onunki (yeni adet satırın türündedir), yoksa null (satırın kendisi).
export function sayimSonDuzeltmesi(db: Db, sayimId: number): Promise<{ adet: number; hurdaNedeniId: number | null } | null> {
  return db.tek(
    `SELECT CASE WHEN s.tur = 'hurda' THEN h.hurda_adet ELSE h.saglam_adet END AS adet, h.hurda_nedeni_id AS "hurdaNedeniId"
       FROM uretim_emirleri_elle_hareket h JOIN uretim_sayimi s ON s.id = h.duzeltilen_sayim_id
      WHERE h.duzeltilen_sayim_id = $1 ORDER BY h.id DESC LIMIT 1`,
    [sayimId],
  );
}

// 4401 D2: elle sayımın girişi (defterin üretim satırı: aynı emir, adım, kişi ve sayım anı) ve girişin öteki olağan sayımları.
// Terminal sayımının girişi yoktur (null). Saatsiz girişte baslangic/bitis boştur.
export function sayiminGirisi(db: Db, sayimId: number): Promise<{ id: number; baslangic: string | null; bitis: string | null; sayimlar: number[] } | null> {
  return db.tek(
    `SELECT h.id, ${NULLU_ISO('h.baslangic')} AS baslangic, ${NULLU_ISO('h.bitis')} AS bitis,
            ARRAY(SELECT o.id FROM uretim_sayimi o WHERE o.emir_id = s.emir_id AND o.is_emri_id = s.is_emri_id AND o.kisi_id = s.kisi_id
                    AND o.zaman = s.zaman AND o.kaynak = 'elle' AND NOT o.duzeltme ORDER BY o.id) AS sayimlar
       FROM uretim_sayimi s JOIN uretim_emirleri_elle_hareket h
         ON h.tur = 'uretim' AND h.uretim_emri_id = s.emir_id AND h.is_emri_id = s.is_emri_id AND h.operator_id = s.kisi_id AND h.kayit_ani = s.zaman
      WHERE s.id = $1 AND s.kaynak = 'elle' ORDER BY h.id LIMIT 1`,
    [sayimId],
  );
}
