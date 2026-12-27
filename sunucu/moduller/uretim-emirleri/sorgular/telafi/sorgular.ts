import type { Db } from '#cekirdek/db.ts';

// 4322 a (Risk x4), 4923: telafinin kaynağı kök emirdir. Kök: birleşen emirden birleştiği emre, koldan üstüne çıkılır; üstü dağıtım kaydı
// (ust_kayit) olan parti kendi başına kaynaktır. AGAC bunun tersidir: her emir tek ağaçtadır, hurdası tek kaynağa sayılır.
export async function telafiKoku(db: Db, emirId: number): Promise<number | null> {
  const r = await db.tek<{ id: number }>(
    `WITH RECURSIVE yol AS (
       SELECT e.id, e.ust_emir_id, e.birlestigi_emir_id, 0 AS derinlik FROM uretim_emri e WHERE e.id = $1
       UNION ALL
       SELECT u.id, u.ust_emir_id, u.birlestigi_emir_id, y.derinlik + 1 FROM yol y JOIN uretim_emri u
           ON u.id = COALESCE(y.birlestigi_emir_id, y.ust_emir_id) AND (y.birlestigi_emir_id IS NOT NULL OR NOT u.ust_kayit)
        WHERE y.derinlik < 50
     )
     SELECT id FROM yol ORDER BY derinlik DESC LIMIT 1`, [emirId]);
  return r?.id ?? null;
}

const AGAC = `agac AS (
       SELECT id, ust_kayit FROM uretim_emri WHERE id = $1
       UNION
       SELECT a.id, a.ust_kayit FROM uretim_emri a JOIN agac u
           ON a.birlestigi_emir_id = u.id OR (a.birlestigi_emir_id IS NULL AND a.ust_emir_id = u.id AND NOT u.ust_kayit)
     )`;

// Telafiler ağacın herhangi bir emrine bağlı olabilir: partinin telafisi, parti ana emre dönünce ana emrin hesabına geçer.
const TELAFI_BAGI = 't.telafi_kaynak_emir_id IN (SELECT id FROM agac)';

// Birleşmeden iptal edilen kolun adedinden vazgeçilmiştir, hurdası ve reddi sayılmaz. Adedi parça olan kolun (5069) mamulü üst emrin
// adedindedir.
const SAYILAN = `sayilan AS (SELECT e.id, e.durum, CASE WHEN e.parca_emir_id IS NULL THEN e.adet ELSE 0 END AS adet, e.ust_kayit, e.saglam_adet FROM agac JOIN uretim_emri e ON e.id = agac.id
                  WHERE e.id = $1 OR e.durum <> 'iptal' OR e.birlestigi_emir_id IS NOT NULL)`;

export interface TelafiSayimi { hurda: number; red: number; onceki: number; bitti: boolean; hedef: number; saglam: number }
// Hurda ve red net sayımdır (düzeltme satırları düşer): kalite kararı da parçayı sayıma yazar, karar kaydı ayrıca toplanmaz. Fason dönüşünün
// hurdası sayıma girmez, kendi defterinden eklenir.
// bitti, hedef, saglam: ağaçta yaşayan emirlerin hepsi bitti mi, adet ve sağlam toplamları; dağıtım kaydının sağlamı partilerinindir, girmez.
export async function telafiSayimi(db: Db, kokId: number): Promise<TelafiSayimi> {
  const r = await db.tek<TelafiSayimi>(
    `WITH RECURSIVE ${AGAC},
     ${SAYILAN},
     yasayan AS (SELECT * FROM sayilan WHERE durum <> 'iptal'),
     kayip AS (
       SELECT s.tur, s.adet FROM uretim_sayimi s WHERE s.emir_id IN (SELECT id FROM sayilan) AND s.tur IN ('hurda', 'red')
       UNION ALL
       SELECT 'hurda', f.hurda_adet FROM uretim_emirleri_fason_hareketi f JOIN uretim_emirleri_is_emri i ON i.id = f.is_emri_id
        WHERE i.uretim_emri_id IN (SELECT id FROM sayilan) AND f.yon = 'donus'
       UNION ALL
       SELECT 'hurda', f.hurda_adet FROM uretim_emirleri_fason_aktarimi f JOIN uretim_emirleri_is_emri i ON i.id = f.is_emri_id
        WHERE i.uretim_emri_id IN (SELECT id FROM sayilan)
     )
     SELECT (SELECT COALESCE(sum(adet) FILTER (WHERE tur = 'hurda'), 0)::int FROM kayip) AS hurda,
            (SELECT COALESCE(sum(adet) FILTER (WHERE tur = 'red'), 0)::int FROM kayip) AS red,
            (SELECT COALESCE(sum(t.adet), 0)::int FROM uretim_emri t WHERE ${TELAFI_BAGI} AND t.durum <> 'iptal') AS onceki,
            (SELECT COALESCE(bool_and(durum = 'bitti'), false) FROM yasayan) AS bitti,
            (SELECT COALESCE(sum(adet), 0)::int FROM yasayan) AS hedef,
            (SELECT COALESCE(sum(saglam_adet) FILTER (WHERE NOT ust_kayit), 0)::int FROM yasayan) AS saglam`, [kokId]);
  return r ?? { hurda: 0, red: 0, onceki: 0, bitti: false, hedef: 0, saglam: 0 };
}

// Kararı yazılmamış hatalı kayıtlar: hangisinin kararı kurul imzasında, kurula sorulur.
export function telafiKararsizHatalilari(db: Db, kokId: number): Promise<{ id: number; adet: number }[]> {
  return db.sorgu<{ id: number; adet: number }>(
    `WITH RECURSIVE ${AGAC}, ${SAYILAN}
     SELECT h.id, h.adet FROM uretim_emirleri_hatali_kaydi h
      WHERE h.uretim_emri_id IN (SELECT id FROM sayilan) AND h.karar IS NULL AND h.iptal_zamani IS NULL ORDER BY h.id`, [kokId]);
}

// Firmadan parça dönmüş fason adımları: dönenin giriş kalitesindeki reddi bunlardan okunur.
export async function telafiDonenFasonlari(db: Db, kokId: number): Promise<number[]> {
  return (await db.sorgu<{ id: number }>(
    `WITH RECURSIVE ${AGAC}, ${SAYILAN}
     SELECT DISTINCT i.id FROM uretim_emirleri_is_emri i JOIN uretim_emirleri_fason_hareketi f ON f.is_emri_id = i.id AND f.yon = 'donus'
      WHERE i.uretim_emri_id IN (SELECT id FROM sayilan) ORDER BY i.id`, [kokId])).map((r) => r.id);
}

export interface TelafiEmriSatiri { id: number; emirNo: string; adet: number; durum: string }
export function kokunTelafileri(db: Db, kokId: number): Promise<TelafiEmriSatiri[]> {
  return db.sorgu<TelafiEmriSatiri>(
    `WITH RECURSIVE ${AGAC} SELECT t.id, t.emir_no AS "emirNo", t.adet, t.durum FROM uretim_emri t WHERE ${TELAFI_BAGI} ORDER BY t.id`, [kokId]);
}
