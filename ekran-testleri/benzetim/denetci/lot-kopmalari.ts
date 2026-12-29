import type { DenetciVt } from './kural.ts';

// Üretim lotunun kaybolduğu yerler (5522). Canlının gece hesabı (stok/lot-sayaclari.ts) aynı şeyi sayar; burası onun sorgularını kullanmaz ki ikisi
// birbirini denetlesin. Her sayı hata değildir: üst işin lotunda duran parça ve kararı lota yazılmamış satır bugünkü kuralın sonucudur.
export const KOPMALAR = {
  lotsuz: 'lotsuz hareket', eksi: 'lotlu eksi satır', yanYana: 'aynı yerde artı ve eksi', ustLot: 'üst işin lotunda duran satır', lotSecilen: 'programın seçtiği lot',
  lotsuzKarar: 'lota yazılmamış karar', tutansiz: 'tutan kaydı olmayan satır',
} as const;
export type KopmaSayilari = Record<keyof typeof KOPMALAR, number>;
export const KOPMA_YOK: KopmaSayilari = { lotsuz: 0, eksi: 0, yanYana: 0, ustLot: 0, lotSecilen: 0, lotsuzKarar: 0, tutansiz: 0 };

export const kopmaMetni = (s: KopmaSayilari): string => (Object.keys(KOPMALAR) as (keyof KopmaSayilari)[]).map((k) => `${KOPMALAR[k]} ${String(s[k])}`).join(', ');
export const kopmalariTopla = (l: readonly KopmaSayilari[]): KopmaSayilari =>
  Object.fromEntries((Object.keys(KOPMALAR) as (keyof KopmaSayilari)[]).map((k) => [k, l.reduce((n, s) => n + s[k], 0)])) as KopmaSayilari;

// Üretim lotu akışına girmiş işler; işaret işin kendisinde, partisinde ya da kolunda olabilir. haricler: turdan önce de var olan işler.
export async function kopmalariOku(vt: DenetciVt, { haricler = [], yalniz = null }: { haricler?: readonly number[]; yalniz?: readonly number[] | null } = {}): Promise<{ is: number; sayilar: KopmaSayilari }> {
  const [s] = await vt.sorgu<KopmaSayilari & { is: number }>(`
    WITH RECURSIVE agac AS (
      SELECT id AS emir, id AS kok FROM uretim_emri WHERE ust_emir_id IS NULL
      UNION ALL SELECT e.id, g.kok FROM agac g JOIN uretim_emri e ON e.ust_emir_id = g.emir
    ),
    lotlu_is AS (
      SELECT g.kok, min(l.zaman) AS an FROM agac g JOIN stok_uretim_lotu_emri l ON l.uretim_emri_id = g.emir
      WHERE g.kok <> ALL($1::int[]) AND ($2::int[] IS NULL OR g.kok = ANY($2)) GROUP BY 1
    ),
    uye AS (SELECT g.emir, g.kok, i.an, u.malzeme_no AS urun FROM agac g JOIN lotlu_is i USING (kok) JOIN uretim_emri u ON u.id = g.kok),
    lotsuz AS (
      SELECT DISTINCT h.id FROM stok_hareketi h LEFT JOIN stok_teslim t ON t.hareket_id = h.id AND t.durum IN ('yolda', 'teslim')
        JOIN uye u ON u.emir = COALESCE(h.uretim_emri_id, t.uretim_emri_id)
      WHERE h.zaman >= u.an AND h.tur <> 'geri_alma' AND COALESCE(h.parti_id, h.hedef_parti_id) IS NULL AND NOT EXISTS (SELECT FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
    ),
    hatali AS (SELECT h.id, h.karar, h.hedef_emir_id FROM uretim_emirleri_hatali_kaydi h JOIN uye u ON u.emir = h.uretim_emri_id WHERE h.iptal_zamani IS NULL),
    -- Süren partisi ya da kolu olan iş; hatalı parçanın kendi kolu bölünme sayılmaz.
    kollu AS (SELECT DISTINCT e.ust_emir_id AS emir FROM uretim_emri e WHERE e.durum <> 'iptal' AND e.ust_emir_id IS NOT NULL AND e.id NOT IN (SELECT hedef_emir_id FROM hatali WHERE hedef_emir_id IS NOT NULL)),
    lotlu AS (
      SELECT b.id, b.malzeme_id, b.konum_id, b.statu_id, b.kalite_durumu, b.miktar, u.kok, u.emir, u.urun, r.hatali_kaydi_id
      FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id LEFT JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id JOIN uye u ON u.emir = COALESCE(r.uretim_emri_id, p.uretim_emri_id)
      WHERE b.miktar <> 0
    ),
    -- Lotsuz satır, oraya lotsuz yazan ve net katkısı satırla aynı yönde olan işindir.
    katki AS (
      SELECT u.kok, h.malzeme_id, y.konum, y.statu, y.kalite, sum(y.m) AS m
      FROM stok_hareketi h LEFT JOIN stok_hareketi asil ON asil.id = h.geri_alinan_id JOIN uye u ON u.emir = COALESCE(h.uretim_emri_id, asil.uretim_emri_id)
        CROSS JOIN LATERAL (VALUES (h.hedef_konum_id, h.hedef_statu_id, COALESCE(h.hedef_kalite_durumu, 'serbest'), h.miktar),
          (h.kaynak_konum_id, h.kaynak_statu_id, COALESCE(h.kaynak_kalite_durumu, 'serbest'), -h.miktar)) y(konum, statu, kalite, m)
      WHERE COALESCE(h.parti_id, h.hedef_parti_id) IS NULL AND y.konum IS NOT NULL GROUP BY 1, 2, 3, 4, 5
    ),
    lotsuz_satir AS (
      SELECT b.id, b.malzeme_id, b.konum_id, b.statu_id, b.kalite_durumu, b.miktar, k.kok FROM stok_bakiye b JOIN katki k
        ON k.malzeme_id = b.malzeme_id AND k.konum = b.konum_id AND k.statu IS NOT DISTINCT FROM b.statu_id AND k.kalite = b.kalite_durumu AND k.m * b.miktar > 0
      WHERE b.parti_id IS NULL
    ),
    yer AS (
      SELECT kok FROM (SELECT kok, malzeme_id, konum_id, statu_id, miktar, true AS lotu_var FROM lotlu UNION ALL SELECT kok, malzeme_id, konum_id, statu_id, miktar, false FROM lotsuz_satir) x
      GROUP BY kok, malzeme_id, konum_id, statu_id HAVING bool_or(lotu_var) AND bool_or(miktar < 0) AND bool_or(miktar > 0)
    )
    SELECT (SELECT count(*) FROM lotlu_is)::int AS "is", (SELECT count(*) FROM lotsuz)::int AS lotsuz, (SELECT count(*) FROM lotlu WHERE miktar < 0)::int AS eksi, (SELECT count(*) FROM yer)::int AS "yanYana",
      (SELECT count(*) FROM lotlu WHERE miktar > 0 AND emir IN (SELECT emir FROM kollu) AND NOT (statu_id IS NULL AND malzeme_id = urun))::int AS "ustLot",
      (SELECT count(*) FROM denetim_kaydi d JOIN uye u ON u.emir::text = d.govde->>'uretimEmriId' WHERE d.yontem = 'POST' AND d.yol = '/stok/uretim-lotlari/sayim-lotu')::int AS "lotSecilen",
      (SELECT count(*) FROM stok_refakat_partisi r JOIN uye u ON u.emir = r.uretim_emri_id
        WHERE r.lot_no IS NOT NULL AND r.kalite_karari IS NULL AND r.durum = 'acik' AND r.birlestigi_refakat_partisi_id IS NULL
          AND CASE WHEN r.hatali_kaydi_id IS NULL THEN r.lot_no ~ '-(K[0-9]+|H|H0[0-9]+)$' ELSE r.hatali_kaydi_id IN (SELECT id FROM hatali WHERE karar IS NOT NULL) END)::int AS "lotsuzKarar",
      (SELECT count(*) FROM (SELECT id FROM lotlu WHERE kalite_durumu IN ('karar_bekliyor', 'red') AND hatali_kaydi_id IS NULL
        UNION SELECT id FROM lotsuz_satir WHERE kalite_durumu IN ('karar_bekliyor', 'red')) x)::int AS tutansiz`, [haricler, yalniz]);
  const { is, ...sayilar } = s ?? { is: 0, ...KOPMA_YOK };
  return { is, sayilar };
}
