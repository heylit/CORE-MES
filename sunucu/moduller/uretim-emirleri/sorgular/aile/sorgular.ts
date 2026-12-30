import type { Db } from '#cekirdek/db.ts';

// 5202: iş ailesinin (iş, partileri, kolları) ham kaydı. Gece stok karşılaştırması adımın aslını buradan kendisi bulur; sayımın yolundaki
// bağ sorgularını (ASLI, YERINE_OP_NO) kullanmaz ki onların hatası da fark olarak görünsün.
export interface AileEmri { id: number; kokId: number; ustId: number | null; bolunmeSira: number | null; no: string; malzemeNo: number | null; durum: string; bitis: string | null; parcaKolu: boolean }
// saglam ve hurda: adımın sayımları; fasonda dönüşleri (parça dönünce stokta hâl değiştirir, adım sonra kapanır). onculler: öncül adımların kimliği;
// dalsız rotada null.
export interface AileAdimi {
  id: number; emirId: number; opNo: number; sira: number; tur: string; kontrolDisi: boolean; altParca: boolean; sinirli: boolean; saglam: number; hurda: number; sayimlar: number; onculler: number[] | null;
}
// İptal edilmiş kayıt önce gelir: adımları işin kendi adımı sanılmaz, aynı adımın süren kaydı onu ezer.
export interface AileHatalisi { isEmriId: number; kaliteId: number; reworkId: number | null; tekrarId: number | null; karar: string | null }
export async function aileKayitlariGetir(db: Db, kokIdler: readonly number[]): Promise<{ emirler: AileEmri[]; adimlar: AileAdimi[]; hatalilar: AileHatalisi[] }> {
  const emirler = await db.sorgu<AileEmri>(
    `WITH RECURSIVE a(id, kok) AS (
       SELECT e.id, e.id FROM uretim_emri e WHERE e.id = ANY($1::int[])
       UNION ALL SELECT e.id, a.kok FROM a JOIN uretim_emri e ON e.ust_emir_id = a.id)
     SELECT e.id, a.kok AS "kokId", e.ust_emir_id AS "ustId", e.bolunme_sira AS "bolunmeSira", e.emir_no AS no, e.malzeme_no AS "malzemeNo", e.durum, e.bitis::text AS bitis, COALESCE(e.parca_carpani, 1) > 1 AS "parcaKolu"
       FROM a JOIN uretim_emri e ON e.id = a.id ORDER BY a.kok, e.id`, [[...kokIdler]]);
  const idler = emirler.map((e) => e.id);
  const adimlar = await db.sorgu<AileAdimi>(
    `SELECT i.id, i.uretim_emri_id AS "emirId", i.op_no AS "opNo", i.sira, i.tur, i.kontrol_disi AS "kontrolDisi",
            i.dugum IS NOT NULL AND i.dugum <> '0' AS "altParca", i.stoga_yansiyan IS NOT NULL AS sinirli,
            COALESCE(f.saglam, s.saglam, 0)::int AS saglam, COALESCE(f.hurda, s.hurda, 0)::int AS hurda, (COALESCE(s.sayimlar, 0) + COALESCE(f.sayimlar, 0))::int AS sayimlar,
            CASE WHEN EXISTS (SELECT 1 FROM uretim_emirleri_is_emri_dali d WHERE d.is_emri_id = i.id)
                 THEN ARRAY(SELECT o.oncul_is_emri_id FROM uretim_emirleri_is_emri_onculu o WHERE o.is_emri_id = i.id ORDER BY o.oncul_is_emri_id) END AS onculler
       FROM uretim_emirleri_is_emri i
       LEFT JOIN LATERAL (SELECT sum(y.adet) FILTER (WHERE y.tur <> 'hurda') AS saglam, sum(y.adet) FILTER (WHERE y.tur = 'hurda') AS hurda, count(*) AS sayimlar
                            FROM uretim_sayimi y WHERE y.is_emri_id = i.id) s ON true
       LEFT JOIN LATERAL (SELECT sum(y.adet) AS saglam, sum(y.hurda_adet) AS hurda, count(*) AS sayimlar
                            FROM uretim_emirleri_fason_hareketi y WHERE y.is_emri_id = i.id AND y.yon = 'donus' HAVING count(*) > 0) f ON true
      WHERE i.uretim_emri_id = ANY($1::int[]) ORDER BY i.uretim_emri_id, i.sira`, [idler]);
  const hatalilar = await db.sorgu<AileHatalisi>(
    `SELECT h.is_emri_id AS "isEmriId", h.kalite_is_emri_id AS "kaliteId", h.rework_is_emri_id AS "reworkId", h.tekrar_is_emri_id AS "tekrarId", h.karar
       FROM uretim_emirleri_hatali_kaydi h WHERE h.uretim_emri_id = ANY($1::int[]) ORDER BY h.iptal_zamani IS NULL, h.id`, [idler]);
  return { emirler, adimlar, hatalilar };
}
// Karşılaştırılacak ailelerin kökleri: açık üyesi olan ya da son üyesi verilen günden beri kapanan.
export const karsilastirilacakKokler = (db: Db, gun: number): Promise<{ id: number }[]> => db.sorgu(
  `WITH RECURSIVE u(id, ust) AS (
     SELECT e.id, e.ust_emir_id FROM uretim_emri e
      WHERE e.malzeme_no IS NOT NULL AND (e.durum IN ('planli', 'basladi') OR COALESCE(e.bitis, e.iptal) >= now() - make_interval(days => $1))
     UNION SELECT e.id, e.ust_emir_id FROM u JOIN uretim_emri e ON e.id = u.ust)
   SELECT id FROM u WHERE ust IS NULL ORDER BY id`, [gun]);

// 5522: iptal edilmemiş hatalı kayıtlarının adedi ve kararı; malzemesi olan adımlar. hedefEmirId: hatalı parçanın kendi kolu, kolsuzsa işin kendisi.
export interface AileKarari { id: number; isEmriId: number; adet: number; karar: string | null; hedefEmirId: number }
export const aileKararlari = (db: Db, emirIdler: readonly number[]): Promise<AileKarari[]> => db.sorgu(
  `SELECT h.id, h.is_emri_id AS "isEmriId", h.adet, h.karar, h.hedef_emir_id AS "hedefEmirId"
     FROM uretim_emirleri_hatali_kaydi h WHERE h.uretim_emri_id = ANY($1::int[]) AND h.iptal_zamani IS NULL ORDER BY h.id`, [[...emirIdler]]);
export const malzemeliAdimlar = async (db: Db, emirIdler: readonly number[]): Promise<number[]> => (await db.sorgu<{ id: number }>(
  `SELECT DISTINCT b.is_emri_id AS id FROM uretim_emirleri_is_emri i JOIN uretim_emirleri_is_emri_bileseni b ON b.is_emri_id = i.id WHERE i.uretim_emri_id = ANY($1::int[])`, [[...emirIdler]])).map((x) => x.id);

// 5515: etkilenmiş olabilecek işlerin gece hesabı bütün işlere bakar, biten iş de içindedir.
export const butunKokler = async (db: Db): Promise<number[]> => (await db.sorgu<{ id: number }>('SELECT id FROM uretim_emri WHERE ust_emir_id IS NULL ORDER BY id')).map((k) => k.id);
// Verilen köklerin aileleri: emir, adım ve sayım satırları sütun sütun dizi olarak; okuyan modül kendi sorgusunda tablo gibi kullanır. isler: emrin ürün
// kartı ve hatalı parçaya ait olmayan son operasyonunun sağlam adedi.
type Hucre = number | string | null;
export interface AileSayimKayitlari { emirler: Hucre[][]; adimlar: Hucre[][]; sayimlar: Hucre[][]; isler: { id: number; emirNo: string; malzemeNo: number | null; sonSaglam: number | null }[] }
const sutunlar = (satirlar: readonly object[], adlar: readonly string[]): Hucre[][] => adlar.map((ad) => satirlar.map((s) => (s as Record<string, Hucre>)[ad] ?? null));
export async function aileSayimKayitlari(db: Db, kokIdler: readonly number[]): Promise<AileSayimKayitlari> {
  const isler = await db.sorgu<{ id: number; ust: number | null; emirNo: string; malzemeNo: number | null; birlestigi: number | null; sonSaglam: number | null }>(
    `WITH RECURSIVE a(id) AS (SELECT unnest($1::int[]) UNION ALL SELECT e.id FROM a JOIN uretim_emri e ON e.ust_emir_id = a.id)
     SELECT e.id, e.ust_emir_id AS ust, e.emir_no AS "emirNo", e.malzeme_no AS "malzemeNo", e.birlestigi_emir_id AS birlestigi,
            (SELECT i.saglam_adet FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = e.id
                AND NOT EXISTS (SELECT 1 FROM uretim_emirleri_hatali_kaydi h WHERE i.id IN (h.kalite_is_emri_id, h.rework_is_emri_id, h.tekrar_is_emri_id)) ORDER BY i.sira DESC LIMIT 1) AS "sonSaglam"
       FROM a JOIN uretim_emri e ON e.id = a.id ORDER BY e.id`, [[...kokIdler]]);
  const idler = isler.map((e) => e.id);
  // Hatalı parçanın kalite adımı parçanın geçtiği bir operasyon değildir: kabul edilen, hatanın görüldüğü operasyonda sayılmış demektir. Reddedilenin adımı
  // hatalı kaydının numarasıyla (hatali) gelir. Öteki kararlarda bu adımın sayımı okunmaz.
  const adimlar = await db.sorgu<{ id: number }>(
    `SELECT i.id, i.uretim_emri_id AS emir, COALESCE(a.op_no, i.op_no) AS op, COALESCE(a.sira, i.sira) AS sira, CASE WHEN a.id IS NULL THEN i.dugum ELSE a.dugum END AS dugum, COALESCE(a.tur, i.tur) AS tur,
            CASE WHEN h.karar = 'red' THEN h.id END AS hatali
       FROM uretim_emirleri_is_emri i LEFT JOIN uretim_emirleri_hatali_kaydi h ON h.kalite_is_emri_id = i.id LEFT JOIN uretim_emirleri_is_emri a ON a.id = h.is_emri_id AND h.karar IN ('kabul', 'sartli_kabul')
      WHERE i.uretim_emri_id = ANY($1::int[]) ORDER BY i.id`, [idler]);
  const sayimlar = await db.sorgu<{ emir: number }>(
    `SELECT s.is_emri_id AS adim, s.emir_id AS emir, s.tur, s.adet, s.zaman::text AS zaman, s.karar_zamani::text AS karar FROM uretim_sayimi s
      WHERE s.emir_id = ANY($1::int[]) AND NOT EXISTS (SELECT 1 FROM uretim_emirleri_hatali_kaydi h WHERE h.kalite_is_emri_id = s.is_emri_id AND (h.karar IS NULL OR h.karar NOT IN ('kabul', 'sartli_kabul', 'red')))
      ORDER BY s.id`, [idler]);
  return {
    isler, emirler: sutunlar(isler, ['id', 'ust', 'emirNo', 'malzemeNo', 'birlestigi']), adimlar: sutunlar(adimlar, ['id', 'emir', 'op', 'sira', 'dugum', 'tur', 'hatali']),
    sayimlar: sutunlar(sayimlar, ['adim', 'emir', 'tur', 'adet', 'zaman', 'karar']),
  };
}

// Verilen köklerin ailelerinde kalite kararı verilmemiş hatalı kayıtları: hatanın görüldüğü operasyon ve bekleyen adet.
export interface AcikHatali { id: number; kok: number; opNo: number; adet: number }
export const acikHatalilar = (db: Db, kokIdler: readonly number[]): Promise<AcikHatali[]> => db.sorgu<AcikHatali>(
  `WITH RECURSIVE a(id, kok) AS (SELECT k, k FROM unnest($1::int[]) k UNION ALL SELECT e.id, a.kok FROM a JOIN uretim_emri e ON e.ust_emir_id = a.id)
   SELECT h.id, a.kok, i.op_no AS "opNo", h.adet
     FROM a JOIN uretim_emirleri_hatali_kaydi h ON h.uretim_emri_id = a.id JOIN uretim_emirleri_is_emri i ON i.id = h.is_emri_id
    WHERE h.karar IS NULL AND h.iptal_zamani IS NULL ORDER BY h.id`, [[...kokIdler]]);

// 5623: "Ayrı ilerler" denmiş parti (kol) ve kendi yaptığı birleşme operasyonu (opNo). Yalnız 5532'den önce ayrı ilerlemiş parti döner: onun birleşme
// operasyonu öncülsüz kopyalanmıştır, sonrakinde öncül yazılır ve parti öteki dalı bekler.
export interface AyriKol { id: number; kokId: number; opNo: number }
export const ayriKollar = (db: Db): Promise<AyriKol[]> => db.sorgu<AyriKol>(
  `WITH RECURSIVE kol AS (
     SELECT DISTINCT ON (k.id) k.id, k.ust_emir_id, i.op_no
       FROM uretim_emri k
       JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = k.id
       JOIN uretim_emirleri_is_emri_dali d ON d.is_emri_id = i.id
      WHERE k.ust_emir_id IS NOT NULL AND k.durum <> 'iptal' AND k.birlestigi_emir_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM uretim_emirleri_is_emri_onculu o WHERE o.is_emri_id = i.id)
        AND EXISTS (SELECT 1 FROM uretim_emirleri_is_emri e WHERE e.uretim_emri_id = k.id AND e.sira < i.sira)
      ORDER BY k.id, i.sira
   ), yol AS (
     SELECT id, op_no, ust_emir_id AS ata FROM kol
     UNION ALL SELECT y.id, y.op_no, e.ust_emir_id FROM yol y JOIN uretim_emri e ON e.id = y.ata WHERE e.ust_emir_id IS NOT NULL)
   SELECT y.id, y.op_no AS "opNo", y.ata AS "kokId" FROM yol y JOIN uretim_emri e ON e.id = y.ata WHERE e.ust_emir_id IS NULL ORDER BY y.id`);
// Verilen köklerin aileleri. hurdaKolu: hatalı parçası hurda ya da ret kararı almış kol. sonSaglam: hatalı parçaya ait olmayan son operasyonun sağlamı.
export interface DalAileEmri {
  id: number; ustId: number | null; no: string; bolunmeSira: number | null; adet: number; durum: string; arsiv: boolean; birlesti: boolean; birlesmeOpNo: number | null; telafili: boolean; hurdaKolu: boolean; sonSaglam: number;
}
// onceki: doğrudan öncüllerin kimliği. acilmis: bitişi sonradan geri alınmış. saglam ve hurda fasonda dönüşlerdir.
export interface DalAileAdimi {
  id: number; emirId: number; opNo: number; sira: number; tur: string; durum: string; dal: string | null; saglam: number; bekleyen: number; hurda: number; onceki: number[]; acilmis: boolean;
}
export async function dalAileleri(db: Db, kokIdler: readonly number[]): Promise<{ emirler: DalAileEmri[]; adimlar: DalAileAdimi[] }> {
  const emirler = await db.sorgu<DalAileEmri>(
    `WITH RECURSIVE a(id) AS (SELECT unnest($1::int[]) UNION ALL SELECT e.id FROM a JOIN uretim_emri e ON e.ust_emir_id = a.id)
     SELECT e.id, e.ust_emir_id AS "ustId", e.emir_no AS no, e.bolunme_sira AS "bolunmeSira", e.adet, e.durum, e.arsiv, e.birlestigi_emir_id IS NOT NULL AS birlesti, e.birlesme_op_no AS "birlesmeOpNo",
            EXISTS (SELECT 1 FROM uretim_emri t WHERE t.telafi_kaynak_emir_id = e.id AND t.durum <> 'iptal') AS telafili,
            EXISTS (SELECT 1 FROM uretim_emirleri_hatali_kaydi h WHERE h.hedef_emir_id = e.id AND h.uretim_emri_id <> e.id AND h.iptal_zamani IS NULL AND h.karar IN ('hurda', 'red')) AS "hurdaKolu",
            COALESCE((SELECT i.saglam_adet FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = e.id
                AND NOT EXISTS (SELECT 1 FROM uretim_emirleri_hatali_kaydi h WHERE i.id IN (h.kalite_is_emri_id, h.rework_is_emri_id, h.tekrar_is_emri_id)) ORDER BY i.sira DESC LIMIT 1), 0) AS "sonSaglam"
       FROM a JOIN uretim_emri e ON e.id = a.id ORDER BY e.id`, [[...kokIdler]]);
  const adimlar = await db.sorgu<DalAileAdimi>(
    `SELECT i.id, i.uretim_emri_id AS "emirId", i.op_no AS "opNo", i.sira, i.tur, i.durum, d.dal, COALESCE(f.saglam, s.saglam) AS saglam, s.bekleyen, COALESCE(f.hurda, s.hurda) AS hurda,
            ARRAY(SELECT o.oncul_is_emri_id FROM uretim_emirleri_is_emri_onculu o WHERE o.is_emri_id = i.id ORDER BY o.oncul_is_emri_id) AS onceki,
            EXISTS (SELECT 1 FROM uretim_emirleri_bitis_geri_alma g WHERE g.is_emri_id = i.id) AS acilmis
       FROM uretim_emirleri_is_emri i
       LEFT JOIN uretim_emirleri_is_emri_dali d ON d.is_emri_id = i.id
       CROSS JOIN LATERAL (SELECT COALESCE(sum(y.adet) FILTER (WHERE y.tur = 'saglam'), 0)::int AS saglam, COALESCE(sum(y.adet) FILTER (WHERE y.tur = 'karar_bekliyor'), 0)::int AS bekleyen,
                                  COALESCE(sum(y.adet) FILTER (WHERE y.tur = 'hurda'), 0)::int AS hurda FROM uretim_sayimi y WHERE y.is_emri_id = i.id) s
       LEFT JOIN LATERAL (SELECT sum(y.adet)::int AS saglam, sum(y.hurda_adet)::int AS hurda FROM uretim_emirleri_fason_hareketi y WHERE y.is_emri_id = i.id AND y.yon = 'donus' HAVING count(*) > 0) f ON true
      WHERE i.uretim_emri_id = ANY($1::int[]) ORDER BY i.uretim_emri_id, i.sira`, [emirler.map((e) => e.id)]);
  return { emirler, adimlar };
}
