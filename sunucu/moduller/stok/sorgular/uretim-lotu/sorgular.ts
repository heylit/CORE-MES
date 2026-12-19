import type { Db } from '#cekirdek/db.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';

// 4620: üretim lotu = numaralı refakat partisi (lot_no dolu). Eski kartlar (lot_no boş) bu listeye girmez.
export interface UretimLotuHam {
  id: number; lotNo: string; kokLotNo: string | null; uretimEmriId: number; malzemeId: number; kaynakLotNo: string | null;
  mamulRevizyonu: string | null; adet: number | null; durum: 'acik' | 'iptal'; kayitZamani: string;
}
export const uretimLotlariListe = (db: Db, sinir: number): Promise<UretimLotuHam[]> =>
  db.sorgu(`SELECT r.id, r.lot_no AS "lotNo", k.lot_no AS "kokLotNo", r.uretim_emri_id AS "uretimEmriId", r.malzeme_id AS "malzemeId",
      p.lot_no AS "kaynakLotNo", r.mamul_revizyonu AS "mamulRevizyonu", r.adet, r.durum, ${zamanMetni('r.kayit_zamani')} AS "kayitZamani"
    FROM stok_refakat_partisi r
    LEFT JOIN stok_refakat_partisi k ON k.id = r.kok_refakat_partisi_id
    LEFT JOIN stok_parti p ON p.id = r.parti_id
    WHERE r.lot_no IS NOT NULL
    ORDER BY r.kayit_zamani DESC, r.id DESC
    LIMIT $1`, [sinir]);

// ---- D2: emir akışı ve hazırlıkta doğum ----------------------------------------------------------------------------------------
// T7: emir üretim lotu akışında mı (işareti ilk hazırlıkta yazılır, silinmez).
export const emirLotAkisinda = async (db: Db, uretimEmriId: number): Promise<boolean> =>
  (await db.tek<{ v: boolean }>('SELECT EXISTS (SELECT 1 FROM stok_uretim_lotu_emri WHERE uretim_emri_id = $1) AS v', [uretimEmriId]))!.v;
export const emirAkisiYaz = (db: Db, uretimEmriId: number, kisiId: number): Promise<unknown> =>
  db.sorgu('INSERT INTO stok_uretim_lotu_emri (uretim_emri_id, kisi_id) VALUES ($1, $2) ON CONFLICT (uretim_emri_id) DO NOTHING', [uretimEmriId, kisiId]);
// Eski akışta açık kartı (numarasız) olan emir yeni akışa geçmez (T7: emir ortasında akış değişmez).
export const emrinEskiKartiVar = async (db: Db, uretimEmriId: number): Promise<boolean> =>
  (await db.tek<{ v: boolean }>(
    "SELECT EXISTS (SELECT 1 FROM stok_refakat_partisi WHERE uretim_emri_id = $1 AND lot_no IS NULL AND durum = 'acik') AS v", [uretimEmriId]))!.v;
export const uretimLotuNoVarMi = async (db: Db, no: string): Promise<boolean> =>
  (await db.tek<{ v: boolean }>('SELECT EXISTS (SELECT 1 FROM stok_refakat_partisi WHERE lot_no = $1) AS v', [no]))!.v;
// Çift doğum anahtarı (toplama adımı + emir): var olan lot döner.
export const adimdanDoganLot = async (db: Db, toplamaAdimiId: number, uretimEmriId: number): Promise<number | null> =>
  (await db.tek<{ id: number }>('SELECT id FROM stok_refakat_partisi WHERE toplama_adimi_id = $1 AND uretim_emri_id = $2', [toplamaAdimiId, uretimEmriId]))?.id ?? null;
// Lot doğumu: emir başına sıra (eski kartlarla aynı sayaç; kilit işlem sonunda bırakılır). Çakışmada null (eşzamanlı ikinci doğum).
export const uretimLotuAc = async (db: Db, r: {
  lotNo: string; uretimEmriId: number; malzemeId: number; partiId: number | null; kisiId: number; adet: number | null;
  rotaRevizyonuId: number | null; mamulRevizyonu: string | null; toplamaAdimiId: number;
}): Promise<number | null> => {
  await islemKilidiAl(db, 'stok_refakat_partisi', r.uretimEmriId);
  return (await db.tek<{ id: number }>(
    `INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, parti_id, acan_kisi_id, adet, lot_no, rota_revizyonu_id, mamul_revizyonu, toplama_adimi_id)
     SELECT $1, COALESCE(max(sira), 0) + 1, $2, $3, $4, $5, $6, $7, $8, $9 FROM stok_refakat_partisi WHERE uretim_emri_id = $1
     ON CONFLICT (toplama_adimi_id, uretim_emri_id) WHERE toplama_adimi_id IS NOT NULL DO NOTHING RETURNING id`,
    [r.uretimEmriId, r.malzemeId, r.partiId, r.kisiId, r.adet, r.lotNo, r.rotaRevizyonuId, r.mamulRevizyonu, r.toplamaAdimiId]))?.id ?? null;
};
// Lotun kendi HM partisi (T2): malzeme + lot başına bir; numarası lot numarasıdır.
export const lotPartisiAc = async (db: Db, p: { malzemeId: number; uretimEmriId: number; refakatPartisiId: number; kisiId: number; lotNo: string; parcaRevizyonu: string | null }): Promise<number> =>
  (await db.tek<{ id: number }>(
    `INSERT INTO stok_parti (malzeme_id, uretim_emri_id, refakat_partisi_id, acan_kisi_id, lot_no, parca_revizyonu) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [p.malzemeId, p.uretimEmriId, p.refakatPartisiId, p.kisiId, p.lotNo, p.parcaRevizyonu]))!.id;
// Hazırlanmış üretim lotlarının partileri (Risk madde 11 notu 2): hazırlık toplaması bunları atlar.
export const uretimLotuPartileri = async (db: Db, partiIdler: readonly number[]): Promise<Set<number>> =>
  partiIdler.length === 0 ? new Set() : new Set((await db.sorgu<{ id: number }>(
    `SELECT p.id FROM stok_parti p JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id
      WHERE p.id = ANY($1::bigint[]) AND r.lot_no IS NOT NULL`, [partiIdler])).map((x) => Number(x.id)));
// Refakat kartı basımı (D2b): numaralı lotun doğarken donan bilgisi; eski kartta null.
export const uretimLotuKunyesi = (db: Db, id: number): Promise<{ lotNo: string; mamulRevizyonu: string | null; rotaRevizyonuId: number | null } | null> =>
  db.tek(`SELECT lot_no AS "lotNo", mamul_revizyonu AS "mamulRevizyonu", rota_revizyonu_id AS "rotaRevizyonuId"
            FROM stok_refakat_partisi WHERE id = $1 AND lot_no IS NOT NULL`, [id]);
// Okut (D3): lotun hammaddesinin durduğu kendi partisi (hazırlıkta açılır; lotsuz kaynaklı lotta yok).
export const uretimLotuHmPartisi = async (db: Db, refakatId: number, malzemeId: number): Promise<number | null> =>
  (await db.tek<{ id: number }>('SELECT id::int FROM stok_parti WHERE refakat_partisi_id = $1 AND malzeme_id = $2 ORDER BY id LIMIT 1', [refakatId, malzemeId]))?.id ?? null;
// Elle yazılan UL numarası (D3): karta çözülür; büyük küçük harf farkı gözetilmez.
export const uretimLotuNoyla = async (db: Db, lotNo: string): Promise<number | null> =>
  (await db.tek<{ id: number }>('SELECT id FROM stok_refakat_partisi WHERE upper(lot_no) = upper($1)', [lotNo]))?.id ?? null;
// D4 (T4): lotun yoldaki teslimi (lotun herhangi bir partisinden); lot yoldayken ikinci teslim açılmaz.
export const uretimLotuYoldakiTeslimi = (db: Db, refakatId: number): Promise<{ id: number; no: string; hedefKonumId: number } | null> =>
  db.tek(`SELECT t.id::int, t.no, t.hedef_konum_id::int AS "hedefKonumId" FROM stok_teslim t JOIN stok_parti p ON p.id = t.parti_id
           WHERE p.refakat_partisi_id = $1 AND t.durum = 'yolda' ORDER BY t.id LIMIT 1`, [refakatId]);
// D4: partinin üretim lotu ve doğduğu hazırlık listesi (numarasız kartın partisinde ya da lotsuz partide null).
export const partininUretimLotu = (db: Db, partiId: number): Promise<{ id: number; uretimEmriId: number; malzemeId: number; toplamaId: number | null } | null> =>
  db.tek(`SELECT r.id::int, r.uretim_emri_id::int AS "uretimEmriId", r.malzeme_id::int AS "malzemeId", a.toplama_id::int AS "toplamaId"
            FROM stok_parti p JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id AND r.lot_no IS NOT NULL
            LEFT JOIN stok_toplama_adimi a ON a.id = r.toplama_adimi_id
           WHERE p.id = $1`, [partiId]);
// D4 (Risk D4 koşul A): listenin bu emre bu malzemede doğurduğu lotlardan hazırlık konumunda stoğu kalan var mı (olaydan değil bakiyeden).
export const hazirliktaLotKaldiMi = async (db: Db, g: { toplamaId: number; uretimEmriId: number; malzemeId: number; konumId: number }): Promise<boolean> =>
  (await db.tek<{ var: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM stok_refakat_partisi r JOIN stok_toplama_adimi a ON a.id = r.toplama_adimi_id
       JOIN stok_parti p ON p.refakat_partisi_id = r.id AND p.malzeme_id = r.malzeme_id
       JOIN stok_bakiye b ON b.parti_id = p.id AND b.konum_id = $4 AND b.miktar > 0
      WHERE a.toplama_id = $1 AND r.uretim_emri_id = $2 AND r.malzeme_id = $3) AS var`,
    [g.toplamaId, g.uretimEmriId, g.malzemeId, g.konumId]))?.var ?? false;
