import type { Db } from '#cekirdek/db.ts';
import { ISO } from '../ortak/sorgular.ts';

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
  girenId: number;
  zaman: string;
}

const SATIR = `h.id, h.uretim_emri_id AS "uretimEmriId", h.is_emri_id AS "isEmriId", h.tur, ${ISO('h.baslangic')} AS baslangic, ${ISO('h.bitis')} AS bitis,
  h.saglam_adet AS "saglamAdet", h.hurda_adet AS "hurdaAdet", h.hurda_nedeni_id AS "hurdaNedeniId", h.operator_id AS "operatorId",
  h.makine_id AS "makineId", h.neden, h.duzeltilen_id AS "duzeltilenId", h.giren_id AS "girenId", ${ISO('h.zaman')} AS zaman`;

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
  neden: string | null; duzeltilenId: number | null; girenId: number;
}

export async function hareketEkle(db: Db, y: ElleHareketYazisi): Promise<number> {
  const satir = await db.tek<{ id: number }>(
    `INSERT INTO uretim_emirleri_elle_hareket
       (uretim_emri_id, is_emri_id, tur, baslangic, bitis, saglam_adet, hurda_adet, hurda_nedeni_id, operator_id, makine_id, neden, duzeltilen_id, giren_id)
     VALUES ($1, $2, $3, $4::timestamptz, $5::timestamptz, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING id`,
    [y.uretimEmriId, y.isEmriId, y.tur, y.baslangic, y.bitis, y.saglamAdet, y.hurdaAdet, y.hurdaNedeniId, y.operatorId, y.makineId, y.neden, y.duzeltilenId, y.girenId],
  );
  if (satir === null) throw new Error('Elle hareket yazılamadı.');
  return satir.id;
}
