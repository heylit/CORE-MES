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

// $1: kök kimlikleri dizisi.
const AGAC = `agac AS (
       SELECT id AS kok, id, ust_kayit FROM uretim_emri WHERE id = ANY($1::int[])
       UNION
       SELECT u.kok, a.id, a.ust_kayit FROM uretim_emri a JOIN agac u
           ON a.birlestigi_emir_id = u.id OR (a.birlestigi_emir_id IS NULL AND a.ust_emir_id = u.id AND NOT u.ust_kayit)
     )`;

// Telafiler ağacın herhangi bir emrine bağlı olabilir: partinin telafisi, parti ana emre dönünce ana emrin hesabına geçer.
const TELAFILER = 'uretim_emri t JOIN agac ON agac.id = t.telafi_kaynak_emir_id';

// Birleşmeden iptal edilen kolun adedinden vazgeçilmiştir, hurdası ve reddi sayılmaz. Adedi parça olan kolun (5069) mamulü üst emrin
// adedindedir.
const SAYILAN = `sayilan AS (SELECT agac.kok, e.id, e.durum, CASE WHEN e.parca_emir_id IS NULL THEN e.adet ELSE 0 END AS adet, e.ust_kayit, e.saglam_adet FROM agac JOIN uretim_emri e ON e.id = agac.id
                  WHERE e.id = agac.kok OR e.durum <> 'iptal' OR e.birlestigi_emir_id IS NOT NULL)`;

export interface TelafiSayimi { hurda: number; red: number; onceki: number; bitti: boolean; hedef: number; saglam: number }
// Hurda ve red net sayımdır (düzeltme satırları düşer): kalite kararı da parçayı sayıma yazar, karar kaydı ayrıca toplanmaz. Fason dönüşünün
// hurdası sayıma girmez, kendi defterinden eklenir.
// bitti, hedef, saglam: ağaçta yaşayan emirlerin hepsi bitti mi, adet ve sağlam toplamları; dağıtım kaydının sağlamı partilerinindir, girmez.
export async function telafiSayimlari(db: Db, kokIdleri: readonly number[]): Promise<Map<number, TelafiSayimi>> {
  const satirlar = await db.sorgu<TelafiSayimi & { kok: number }>(
    `WITH RECURSIVE ${AGAC},
     ${SAYILAN},
     yasayan AS (SELECT kok, bool_and(durum = 'bitti') AS bitti, sum(adet) AS hedef, sum(saglam_adet) FILTER (WHERE NOT ust_kayit) AS saglam FROM sayilan WHERE durum <> 'iptal' GROUP BY kok),
     kayip AS (
       SELECT y.kok, s.tur, s.adet FROM sayilan y JOIN uretim_sayimi s ON s.emir_id = y.id WHERE s.tur IN ('hurda', 'red')
       UNION ALL
       SELECT y.kok, 'hurda', f.hurda_adet FROM sayilan y JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = y.id JOIN uretim_emirleri_fason_hareketi f ON f.is_emri_id = i.id WHERE f.yon = 'donus'
       UNION ALL
       SELECT y.kok, 'hurda', f.hurda_adet FROM sayilan y JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = y.id JOIN uretim_emirleri_fason_aktarimi f ON f.is_emri_id = i.id
     ),
     kayiplar AS (SELECT kok, sum(adet) FILTER (WHERE tur = 'hurda') AS hurda, sum(adet) FILTER (WHERE tur = 'red') AS red FROM kayip GROUP BY kok),
     onceki AS (SELECT agac.kok, sum(t.adet) AS adet FROM ${TELAFILER} WHERE t.durum <> 'iptal' GROUP BY agac.kok)
     SELECT k.id AS kok, COALESCE(l.hurda, 0)::int AS hurda, COALESCE(l.red, 0)::int AS red, COALESCE(o.adet, 0)::int AS onceki,
            COALESCE(y.bitti, false) AS bitti, COALESCE(y.hedef, 0)::int AS hedef, COALESCE(y.saglam, 0)::int AS saglam
       FROM unnest($1::int[]) AS k (id) LEFT JOIN yasayan y ON y.kok = k.id LEFT JOIN kayiplar l ON l.kok = k.id LEFT JOIN onceki o ON o.kok = k.id`, [[...kokIdleri]]);
  return new Map(satirlar.map(({ kok, ...t }) => [kok, t]));
}

// Kararı yazılmamış hatalı kayıtlar: hangisinin kararı kurul imzasında, kurula sorulur.
export function telafiKararsizHatalilari(db: Db, kokId: number): Promise<{ id: number; adet: number }[]> {
  return db.sorgu<{ id: number; adet: number }>(
    `WITH RECURSIVE ${AGAC}, ${SAYILAN}
     SELECT h.id, h.adet FROM uretim_emirleri_hatali_kaydi h
      WHERE h.uretim_emri_id IN (SELECT id FROM sayilan) AND h.karar IS NULL AND h.iptal_zamani IS NULL ORDER BY h.id`, [[kokId]]);
}

// Firmadan parça dönmüş fason adımları, kökleriyle: dönenin giriş kalitesindeki reddi bunlardan okunur.
export function telafiDonenFasonlari(db: Db, kokIdleri: readonly number[]): Promise<{ kok: number; isEmriId: number }[]> {
  return db.sorgu<{ kok: number; isEmriId: number }>(
    `WITH RECURSIVE ${AGAC}, ${SAYILAN}
     SELECT DISTINCT y.kok, i.id AS "isEmriId" FROM sayilan y JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = y.id JOIN uretim_emirleri_fason_hareketi f ON f.is_emri_id = i.id AND f.yon = 'donus'
      ORDER BY i.id`, [[...kokIdleri]]);
}

export interface TelafiEmriSatiri { id: number; emirNo: string; adet: number; durum: string }
export function kokunTelafileri(db: Db, kokId: number): Promise<TelafiEmriSatiri[]> {
  return db.sorgu<TelafiEmriSatiri>(
    `WITH RECURSIVE ${AGAC} SELECT t.id, t.emir_no AS "emirNo", t.adet, t.durum FROM ${TELAFILER} ORDER BY t.id`, [[kokId]]);
}
