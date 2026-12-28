import type { Db } from '#cekirdek/db.ts';
import { ISO } from '../sorgular/ortak/sorgular.ts';

// 4320: parçaya bağlı öğrenilen notları (uretim_emirleri_ders) ve "uygulanmalı" notun emirde geçildiği iz (uretim_emirleri_ders_onay).
export interface DersSatiri {
  id: number; malzemeNo: number; emirId: number | null; emirNo: string | null; opNo: number | null; kategori: string; metin: string;
  etki: string; revizyonKodu: string | null; yazanId: number; zaman: string;
}

const DERS = `d.id, d.malzeme_no AS "malzemeNo", d.emir_id AS "emirId", e.emir_no AS "emirNo", d.op_no AS "opNo", d.kategori, d.metin,
  d.etki, d.revizyon_kodu AS "revizyonKodu", d.yazan_id AS "yazanId", ${ISO('d.zaman')} AS zaman`;

// Kaldırılmamış notlar, yeniden eskiye.
export function parcaDersleri(db: Db, malzemeNo: number): Promise<DersSatiri[]> {
  return db.sorgu<DersSatiri>(
    `SELECT ${DERS} FROM uretim_emirleri_ders d LEFT JOIN uretim_emri e ON e.id = d.emir_id
     WHERE d.malzeme_no = $1 AND d.kaldiran_id IS NULL ORDER BY d.id DESC`,
    [malzemeNo],
  );
}

// Parça geçmişi (Risk d4): parçanın son bitmiş emirleri tek sorguda; adım, sayım, makine süresi ve son durum emir başına alt sorgudur,
// emir başına ayrı okuma yoktur. Partilere dağıtılmış emrin üst kaydı üretim yapmaz, sayılmaz (partileri sayılır).
export interface GecmisSatiri {
  emirId: number; emirNo: string; bitis: string; adet: number; saglam: number | null; sayimVar: boolean; hurda: number;
  hataliKayit: number; sonDurum: string | null;
  oplar: { opNo: number; ad: string; ayarDk: string | null; birimDk: string | null; fason: boolean; gercekSn: number | null }[];
}
export function parcaGecmisi(db: Db, malzemeNo: number, sinir: number): Promise<GecmisSatiri[]> {
  return db.sorgu<GecmisSatiri>(
    `SELECT e.id AS "emirId", e.emir_no AS "emirNo", ${ISO('e.bitis')} AS bitis, e.adet, e.saglam_adet AS saglam,
            EXISTS (SELECT 1 FROM uretim_sayimi s WHERE s.emir_id = e.id) AS "sayimVar",
            COALESCE((SELECT sum(s.adet) FROM uretim_sayimi s WHERE s.emir_id = e.id AND s.tur = 'hurda'), 0)::int AS hurda,
            (SELECT count(*) FROM uretim_emirleri_hatali_kaydi h WHERE h.uretim_emri_id = e.id AND h.iptal_zamani IS NULL AND h.bolunen_kayit_id IS NULL)::int AS "hataliKayit",
            (SELECT sd.metin FROM uretim_emri_son_durum sd WHERE sd.emir_id = e.id ORDER BY sd.id DESC LIMIT 1) AS "sonDurum",
            COALESCE((SELECT json_agg(json_build_object(
                        'opNo', i.op_no, 'ad', i.ad, 'ayarDk', i.ayar_suresi_dk::text, 'birimDk', i.birim_sure_dk::text, 'fason', (i.fason_firma_id IS NOT NULL OR i.fason_firmasiz),
                        'gercekSn', (SELECT sum(extract(epoch FROM (k.bitis - k.baslama)))::float8 FROM uretim_emirleri_makine_kullanimi k
                                      WHERE k.is_emri_id = i.id AND k.bitis IS NOT NULL)) ORDER BY i.sira)
                        FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = e.id), '[]'::json) AS oplar
       FROM uretim_emri e
      WHERE e.malzeme_no = $1 AND e.durum = 'bitti' AND e.bitis IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM uretim_emri p WHERE p.ust_emir_id = e.id)
      ORDER BY e.bitis DESC, e.id DESC
      LIMIT $2`,
    [malzemeNo, sinir],
  );
}

// Not yazılırken emrin parçası ve sabitlenmiş parça (çizim) revizyonu.
export function dersEmri(db: Db, emirId: number): Promise<{ malzemeNo: number | null; revizyonId: number | null; revizyonKodu: string | null; oplar: number[] } | null> {
  return db.tek(
    `SELECT e.malzeme_no AS "malzemeNo", e.parca_cizim_revizyon_id AS "revizyonId", e.parca_revizyon_kodu AS "revizyonKodu",
            ARRAY(SELECT i.op_no FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = e.id) AS oplar
       FROM uretim_emri e WHERE e.id = $1`,
    [emirId],
  );
}
export async function dersEkle(db: Db, d: {
  malzemeNo: number; emirId: number | null; opNo: number | null; kategori: string; metin: string; etki: string; revizyonId: number | null;
  revizyonKodu: string | null; yazanId: number;
}): Promise<number> {
  const r = await db.tek<{ id: number }>(
    `INSERT INTO uretim_emirleri_ders (malzeme_no, emir_id, op_no, kategori, metin, etki, revizyon_id, revizyon_kodu, yazan_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
    [d.malzemeNo, d.emirId, d.opNo, d.kategori, d.metin, d.etki, d.revizyonId, d.revizyonKodu, d.yazanId],
  );
  if (r === null) throw new Error('uretim_emirleri_ders yazılamadı');
  return r.id;
}
export function dersBul(db: Db, id: number, kilitle = false): Promise<{ malzemeNo: number; yazanId: number; kaldirildi: boolean } | null> {
  return db.tek(
    `SELECT malzeme_no AS "malzemeNo", yazan_id AS "yazanId", kaldiran_id IS NOT NULL AS kaldirildi FROM uretim_emirleri_ders WHERE id = $1${kilitle ? ' FOR UPDATE' : ''}`,
    [id],
  );
}
// Yalnız kaldırılmamış satır kaldırılır; eşanlı ikinci kaldırma satır bulamaz (false).
export async function dersKaldir(db: Db, id: number, kisiId: number): Promise<boolean> {
  const r = await db.tek<{ id: number }>(
    'UPDATE uretim_emirleri_ders SET kaldiran_id = $2, kaldirma_zamani = now() WHERE id = $1 AND kaldiran_id IS NULL RETURNING id', [id, kisiId],
  );
  return r !== null;
}

// Bu emirdeki okundu onayları (not başına en çok bir).
// Terminal (D4): iş emrinin OP numarası; iş emri bu emrin değilse null.
export function isEmriOpu(db: Db, emirId: number, isEmriId: number): Promise<{ opNo: number } | null> {
  return db.tek('SELECT op_no AS "opNo" FROM uretim_emirleri_is_emri WHERE id = $1 AND uretim_emri_id = $2', [isEmriId, emirId]);
}
export function emirDersOnaylari(db: Db, emirId: number): Promise<{ dersId: number; kisiId: number; zaman: string }[]> {
  return db.sorgu(
    `SELECT ders_id AS "dersId", kisi_id AS "kisiId", ${ISO('zaman')} AS zaman FROM uretim_emirleri_ders_onay WHERE emir_id = $1`, [emirId],
  );
}
// Onay yalnız bu parçanın kaldırılmamış "uygulanmalı" notuna yazılır; aynı not bu emirde ikinci kez yazılmaz (önceki onay kalır).
export function dersOnayEkle(db: Db, emirId: number, malzemeNo: number, dersIdler: readonly number[], kisiId: number): Promise<{ dersId: number }[]> {
  return db.sorgu(
    `INSERT INTO uretim_emirleri_ders_onay (ders_id, emir_id, kisi_id)
     SELECT d.id, $1, $4 FROM uretim_emirleri_ders d
      WHERE d.id = ANY($3::int[]) AND d.malzeme_no = $2 AND d.etki = 'uygulanmali' AND d.kaldiran_id IS NULL
     ON CONFLICT ON CONSTRAINT uretim_emirleri_ders_onay_tek DO NOTHING
     RETURNING ders_id AS "dersId"`,
    [emirId, malzemeNo, [...dersIdler], kisiId],
  );
}
