import type { Db } from '#cekirdek/db.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { KaliteDurumu, KonumTuru } from '#paylasilan/sozlesme/stok.ts';
import { AYRILMIS_SQL, TESLIM_SECIMI } from '../ortak/sorgular.ts';
import type { TeslimHam } from '../teslim/sorgular.ts';

// ---- Refakat partisi (kart #123): emir + depodan verilen lot ------------------------------------------------------------
export interface RefakatPartisiHam {
  id: number; uretimEmriId: number; sira: number; malzemeId: number; partiId: number | null; lotNo: string | null; tedarikciPartiNo: string | null; dokumNo: string | null; sertifikaNo: string | null;
  durum: 'acik' | 'iptal'; surum: number; kayitZamani: string; verilen: string;
  // 3337-3 a: kartın açılışta yazılan parça adedi; eski kartta null.
  adet: number | null;
  ustRefakatPartisiId: number | null; birlestigiRefakatPartisiId: number | null; birlesmeZamani: string | null; lotaBaglanmaZamani: string | null;
  // 4620: üretim lotu numarası (eski kartta null); kartın adı odur.
  uretimLotNo: string | null;
  // 4620 D5d: -K lotunun kalite kararı (kararsızken ve öteki kartlarda null).
  kaliteKarari: string | null;
  // 4877: bölünmüş hatalı lotunun bugün geçerli etiketleri; bölünmemişte null.
  bolunenler: { lotNo: string; adet: number | null }[] | null;
}
// Yeniden bölünmüş ara lot geçerli etiket değildir, onun yerine geçenler sayılır.
const BOLUNENLER = `CASE WHEN r.durum = 'iptal' THEN (
     WITH RECURSIVE b(id, derinlik) AS (
       SELECT c.id, 1 FROM stok_refakat_partisi c WHERE c.bolunen_refakat_partisi_id = r.id
       UNION ALL SELECT c.id, b.derinlik + 1 FROM b JOIN stok_refakat_partisi c ON c.bolunen_refakat_partisi_id = b.id WHERE b.derinlik < 1000)
     SELECT json_agg(json_build_object('lotNo', y.lot_no, 'adet', y.adet) ORDER BY y.id) FROM b JOIN stok_refakat_partisi y ON y.id = b.id
      WHERE NOT EXISTS (SELECT 1 FROM stok_refakat_partisi c WHERE c.bolunen_refakat_partisi_id = y.id)) END`;
// Verilen (Soru 137 a): partinin emrine o lottan depo konumlarından üretim tarafına yapılan teslimler eksi depoya dönenler; istasyonlar
// arası teslim yeniden sayılmaz. Alınan teslimde alınan, yoldakinde gönderilen miktar.
const REFAKAT_SECIMI = `SELECT r.id, r.uretim_emri_id AS "uretimEmriId", r.sira, r.malzeme_id AS "malzemeId", r.parti_id AS "partiId", p.lot_no AS "lotNo",
  p.tedarikci_parti_no AS "tedarikciPartiNo", p.dokum_no AS "dokumNo", p.sertifika_no AS "sertifikaNo", r.durum, r.surum, r.adet, ${zamanMetni('r.kayit_zamani')} AS "kayitZamani",
  r.ust_refakat_partisi_id AS "ustRefakatPartisiId", r.birlestigi_refakat_partisi_id AS "birlestigiRefakatPartisiId", ${zamanMetni('r.birlesme_zamani')} AS "birlesmeZamani",
  ${zamanMetni('r.lota_baglanma_zamani')} AS "lotaBaglanmaZamani", r.lot_no AS "uretimLotNo", r.kalite_karari AS "kaliteKarari", ${BOLUNENLER} AS bolunenler,
  (SELECT COALESCE(sum((CASE WHEN tk.tur IN ('raf_gozu', 'kabul', 'depo_zemini') THEN 1 ELSE 0 END - CASE WHEN th.tur IN ('raf_gozu', 'kabul', 'depo_zemini') THEN 1 ELSE 0 END)
      * CASE t.durum WHEN 'teslim' THEN t.alinan ELSE t.miktar END), 0)
     FROM stok_teslim t JOIN stok_konum tk ON tk.id = t.kaynak_konum_id JOIN stok_konum th ON th.id = t.hedef_konum_id
    WHERE t.uretim_emri_id = r.uretim_emri_id AND t.parti_id = r.parti_id AND t.durum IN ('yolda', 'teslim'))::text AS verilen
  FROM stok_refakat_partisi r LEFT JOIN stok_parti p ON p.id = r.parti_id`;
export const refakatPartisiBul = (db: Db, id: number, kilit = false): Promise<RefakatPartisiHam | null> =>
  db.tek(`${REFAKAT_SECIMI} WHERE r.id = $1${kilit ? ' FOR UPDATE OF r' : ''}`, [id]);
export const refakatPartileriBul = (db: Db, idler: readonly number[]): Promise<RefakatPartisiHam[]> =>
  db.sorgu(`${REFAKAT_SECIMI} WHERE r.id = ANY($1::int[]) ORDER BY r.id`, [idler]);
export const acikRefakatPartisi = (db: Db, uretimEmriId: number, partiId: number): Promise<RefakatPartisiHam | null> =>
  db.tek(`${REFAKAT_SECIMI} WHERE r.uretim_emri_id = $1 AND r.parti_id = $2 AND r.durum = 'acik' AND r.lot_no IS NULL`, [uretimEmriId, partiId]);
// Refakat kartları sayfası (kart #708): en yeni kart önce; iptal kart yalnız istenince.
export const refakatKartlariListe = (db: Db, iptalDahil: boolean, sinir: number, malzemeId: number | null = null): Promise<RefakatPartisiHam[]> =>
  db.sorgu(`${REFAKAT_SECIMI} WHERE ($1 OR r.durum = 'acik') AND ($3::int IS NULL OR r.malzeme_id = $3) ORDER BY r.kayit_zamani DESC, r.id DESC LIMIT $2`, [iptalDahil, sinir, malzemeId]);
export const emrinRefakatPartileri = (db: Db, uretimEmriId: number): Promise<RefakatPartisiHam[]> =>
  db.sorgu(`${REFAKAT_SECIMI} WHERE r.uretim_emri_id = $1 ORDER BY r.sira`, [uretimEmriId]);
export const emirlerinRefakatPartileri = (db: Db, emirIdleri: readonly number[]): Promise<RefakatPartisiHam[]> =>
  db.sorgu(`${REFAKAT_SECIMI} WHERE r.uretim_emri_id = ANY($1::int[]) ORDER BY r.uretim_emri_id, r.sira`, [emirIdleri]);
// İstasyonda satırı olan kartlar: kartın lotu ya da kartla sayılmış üretim partisi istasyonun konumunda artı bakiyede.
export const istasyondaSatiriOlanKartlar = async (db: Db, kartIdler: readonly number[], istasyonId: number): Promise<Set<number>> =>
  new Set((await db.sorgu<{ id: number }>(
    `SELECT DISTINCT r.id FROM stok_refakat_partisi r
       JOIN stok_bakiye b ON b.miktar > 0 AND (b.parti_id = r.parti_id OR b.parti_id IN (SELECT p.id FROM stok_parti p WHERE p.refakat_partisi_id = r.id))
       JOIN stok_konum k ON k.id = b.konum_id AND k.istasyon_id = $2
      WHERE r.id = ANY($1::int[])`, [kartIdler, istasyonId])).map((x) => x.id));
// Eski akış kartı (numarasız; 4620 E3 yalnız yeni akışta değişti). Tek kart okuyan sorgular (açık kart, istisna kartı) numaralı lotu görmez (Risk D1 notu 1). Sıra emir başına artar; aynı emre eşzamanlı iki açılış sırayla girer (kilit işlem sonunda bırakılır).
export const refakatPartisiAc = async (db: Db, r: { uretimEmriId: number; malzemeId: number; partiId: number; kisiId: number; ustRefakatPartisiId?: number | null; adet?: number | null }): Promise<number | null> => {
  await islemKilidiAl(db, 'stok_refakat_partisi', r.uretimEmriId);
  return (await db.tek<{ id: number }>(
    `INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, parti_id, acan_kisi_id, ust_refakat_partisi_id, adet)
     SELECT $1, COALESCE(max(sira), 0) + 1, $2, $3, $4, $5, $6 FROM stok_refakat_partisi WHERE uretim_emri_id = $1
     ON CONFLICT (uretim_emri_id, parti_id) WHERE durum = 'acik' AND lot_no IS NULL DO NOTHING RETURNING id`,
    [r.uretimEmriId, r.malzemeId, r.partiId, r.kisiId, r.ustRefakatPartisiId ?? null, r.adet ?? null]))?.id ?? null;
};
// 3337-3 a: emrin bir malzemedeki açık, birleşmemiş kartları ve yazılmış adetleri (adetsiz eski kart sayılmaz). Üretim lotunun adedi doğum
// adedidir; ondan ayrılanlar kendi satırındadır.
export const emrinKartAdetleri = (db: Db, uretimEmriId: number, malzemeId: number): Promise<{ id: number; adet: number; uretimLotu: boolean }[]> =>
  db.sorgu(
    `SELECT id, adet, lot_no IS NOT NULL AS "uretimLotu" FROM stok_refakat_partisi
      WHERE uretim_emri_id = $1 AND malzeme_id = $2 AND durum = 'acik' AND birlestigi_refakat_partisi_id IS NULL AND adet IS NOT NULL`,
    [uretimEmriId, malzemeId]);
// 3337-3 a: kartların bölünmüş kollara giden parçası: alttaki açık, birleşmemiş kartların adetleri (adetsiz kart sayılmaz).
export const kollardakiAdetler = async (db: Db, kartIdleri: readonly number[]): Promise<Map<number, number>> =>
  new Map((await db.sorgu<{ ust: number; n: number }>(
    `SELECT ust_refakat_partisi_id AS ust, sum(adet)::int AS n FROM stok_refakat_partisi
      WHERE ust_refakat_partisi_id = ANY($1::int[]) AND durum = 'acik' AND birlestigi_refakat_partisi_id IS NULL AND adet IS NOT NULL
      GROUP BY ust_refakat_partisi_id`,
    [[...kartIdleri]])).map((r) => [r.ust, r.n]));
// Birleşen kartın okutulması birleştiği karta yönlenir (kart #126); zincir derinliği sınırlıdır, döngü sonsuz yürümez.
export const etkinRefakatPartisiBul = async (db: Db, id: number): Promise<RefakatPartisiHam | null> => {
  const son = await db.tek<{ id: number }>(
    `WITH RECURSIVE z(id, sonraki, derinlik) AS (
       SELECT id, birlestigi_refakat_partisi_id, 0 FROM stok_refakat_partisi WHERE id = $1
       UNION ALL SELECT r.id, r.birlestigi_refakat_partisi_id, z.derinlik + 1 FROM z JOIN stok_refakat_partisi r ON r.id = z.sonraki WHERE z.derinlik < 20)
     SELECT id FROM z ORDER BY derinlik DESC LIMIT 1`, [id]);
  return son === null ? null : refakatPartisiBul(db, son.id);
};
export const refakatBirlestir = (db: Db, id: number, hedefId: number): Promise<{ id: number } | null> =>
  db.tek(
    `UPDATE stok_refakat_partisi SET birlestigi_refakat_partisi_id = $2, birlesme_zamani = now(), surum = surum + 1
      WHERE id = $1 AND birlestigi_refakat_partisi_id IS NULL RETURNING id`, [id, hedefId]);
export const altRefakatPartileri = (db: Db, id: number): Promise<RefakatPartisiHam[]> =>
  db.sorgu(`${REFAKAT_SECIMI} WHERE r.ust_refakat_partisi_id = $1 ORDER BY r.id`, [id]);
export const birlesenRefakatPartileri = (db: Db, id: number): Promise<RefakatPartisiHam[]> =>
  db.sorgu(`${REFAKAT_SECIMI} WHERE r.birlestigi_refakat_partisi_id = $1 ORDER BY r.id`, [id]);
export const lotunRefakatPartileri = (db: Db, partiId: number): Promise<RefakatPartisiHam[]> =>
  db.sorgu(`${REFAKAT_SECIMI} WHERE r.parti_id = $1 ORDER BY r.id`, [partiId]);
// Kartın soyu: kendisi, üst kartları ve ona (dolaylı) birleşen kartlar. Kartla sayımda malzeme önce bu kartların lot ve çıktılarından seçilir.
export const refakatSoyu = async (db: Db, id: number): Promise<number[]> =>
  (await db.sorgu<{ id: number }>(
    `WITH RECURSIVE ust(id, derinlik) AS (
       SELECT id, 0 FROM stok_refakat_partisi WHERE id = $1
       UNION ALL SELECT r.ust_refakat_partisi_id, u.derinlik + 1 FROM ust u JOIN stok_refakat_partisi r ON r.id = u.id
        WHERE r.ust_refakat_partisi_id IS NOT NULL AND u.derinlik < 20),
     gelen(id, derinlik) AS (
       SELECT id, 0 FROM stok_refakat_partisi WHERE id = $1
       UNION ALL SELECT r.id, g.derinlik + 1 FROM gelen g JOIN stok_refakat_partisi r ON r.birlestigi_refakat_partisi_id = g.id WHERE g.derinlik < 20)
     SELECT id FROM ust UNION SELECT id FROM gelen`, [id])).map((r) => r.id);
// Lotun kartları (lot izi): lotu taşıyan kartlar, parti üretim partisiyse onu üreten kart, bunların alt (kol) kartları ve bunlara
// (dolaylı) birleşenler. Üretim lotunda soyundan doğanlar da gelir (bölme, hatalı, numara değişimi): eski numara aranınca yenileri görünür. Lota bağlanırken başka karta birleşen istisna kartı lotu almaz; birleşme bağıyla gelir.
export const lotunKartlari = async (db: Db, partiId: number): Promise<number[]> =>
  (await db.sorgu<{ id: number }>(
    `WITH RECURSIVE k(id, derinlik) AS (
       SELECT r.id, 0 FROM stok_refakat_partisi r
        WHERE r.parti_id = $1 OR r.id = (SELECT p.refakat_partisi_id FROM stok_parti p WHERE p.id = $1)
       UNION SELECT r.id, k.derinlik + 1 FROM k JOIN stok_refakat_partisi r ON r.ust_refakat_partisi_id = k.id OR r.birlestigi_refakat_partisi_id = k.id
          OR EXISTS (SELECT 1 FROM stok_uretim_lotu_soyu s WHERE s.ust_refakat_partisi_id = k.id AND s.alt_refakat_partisi_id = r.id AND s.tur <> 'tuketim')
        WHERE k.derinlik < 20)
     SELECT DISTINCT id FROM k ORDER BY id`, [partiId])).map((r) => r.id);
export interface RefakatCiktisiHam { partiId: number; lotNo: string; malzemeId: number; refakatPartisiId: number; eldeki: string }
// Kartlarla sayılan üretim partileri ve bugün elde kalanı (bütün konumlar; kalite durumu ayrılmaz).
export const refakatCiktilari = (db: Db, kartlar: readonly number[]): Promise<RefakatCiktisiHam[]> =>
  db.sorgu(
    `SELECT p.id AS "partiId", p.lot_no AS "lotNo", p.malzeme_id AS "malzemeId", p.refakat_partisi_id AS "refakatPartisiId",
            COALESCE((SELECT sum(b.miktar) FROM stok_bakiye b WHERE b.parti_id = p.id), 0)::text AS eldeki
       FROM stok_parti p WHERE p.refakat_partisi_id = ANY($1::int[]) ORDER BY p.id`, [kartlar]);
export interface RefakatSevkiHam { hareketId: number; zaman: string; malzemeId: number; partiId: number; lotNo: string; miktar: string; uretimEmriId: number | null; aciklama: string | null }
// Kartların üretim partilerinden yapılmış, geri alınmamış sevk çıkışları.
export const refakatSevkleri = (db: Db, kartlar: readonly number[]): Promise<RefakatSevkiHam[]> =>
  db.sorgu(
    `SELECT h.id AS "hareketId", ${zamanMetni('h.zaman')} AS zaman, h.malzeme_id AS "malzemeId", h.parti_id AS "partiId", p.lot_no AS "lotNo", h.miktar::text AS miktar,
            h.uretim_emri_id AS "uretimEmriId", h.aciklama
       FROM stok_hareketi h JOIN stok_parti p ON p.id = h.parti_id
      WHERE p.refakat_partisi_id = ANY($1::int[]) AND h.tur = 'cikis' AND h.cikis_nedeni = 'sevk'
        AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
      ORDER BY h.zaman, h.id`, [kartlar]);
export const refakatPartisiIptal = (db: Db, id: number, surum: number, kisiId: number): Promise<{ id: number } | null> =>
  db.tek(
    `UPDATE stok_refakat_partisi SET durum = 'iptal', iptal_eden_kisi_id = $3, iptal_zamani = now(), surum = surum + 1
      WHERE id = $1 AND surum = $2 AND durum = 'acik' RETURNING id`, [id, surum, kisiId]);
// Emir iptal olunca emrin açık kartlarından teslimi ve üretim sayımı olmayanlar aynı işlemde kapanır (elle iptalle aynı ölçüt,
// refakatIptalEngeli); teslimli ya da sayımlı kart iz bozulmasın diye açık kalır ve listede "Emir iptal" rozetiyle görünür. Kapalı karta dokunulmaz.
export const emrinAcikRefakatPartileriniKapat = async (db: Db, uretimEmriId: number, kisiId: number): Promise<number> =>
  (await db.sorgu(
    `UPDATE stok_refakat_partisi r SET durum = 'iptal', iptal_eden_kisi_id = $2, iptal_zamani = now(), surum = surum + 1
      WHERE r.uretim_emri_id = $1 AND r.durum = 'acik'
        AND NOT EXISTS (SELECT 1 FROM stok_parti p WHERE p.refakat_partisi_id = r.id)
        AND (SELECT COALESCE(sum((CASE WHEN tk.tur IN ('raf_gozu', 'kabul', 'depo_zemini') THEN 1 ELSE 0 END - CASE WHEN th.tur IN ('raf_gozu', 'kabul', 'depo_zemini') THEN 1 ELSE 0 END)
              * CASE t.durum WHEN 'teslim' THEN t.alinan ELSE t.miktar END), 0)
               FROM stok_teslim t JOIN stok_konum tk ON tk.id = t.kaynak_konum_id JOIN stok_konum th ON th.id = t.hedef_konum_id
              WHERE t.uretim_emri_id = r.uretim_emri_id AND t.parti_id = r.parti_id AND t.durum IN ('yolda', 'teslim')) <= 0
      RETURNING r.id`, [uretimEmriId, kisiId])).length;
// 5060: kapanmış işin eksisi için açılıp malzemesi gitmeyen kart: emrin bu lottan yolda ya da alınmış teslimi ve sayımı yoksa kapanır.
export const teslimsizKartiKapat = async (db: Db, uretimEmriId: number, partiId: number, kisiId: number): Promise<number> =>
  (await db.sorgu(
    `UPDATE stok_refakat_partisi r SET durum = 'iptal', iptal_eden_kisi_id = $3, iptal_zamani = now(), surum = surum + 1
      WHERE r.uretim_emri_id = $1 AND r.parti_id = $2 AND r.durum = 'acik' AND NOT EXISTS (SELECT 1 FROM stok_parti p WHERE p.refakat_partisi_id = r.id)
        AND NOT EXISTS (SELECT 1 FROM stok_teslim t WHERE t.uretim_emri_id = $1 AND t.parti_id = $2 AND t.durum IN ('yolda', 'teslim'))
      RETURNING r.id`, [uretimEmriId, partiId, kisiId])).length;
export const refakatPartisiVarMi = async (db: Db, id: number): Promise<boolean> => (await db.tek('SELECT 1 FROM stok_refakat_partisi WHERE id = $1', [id])) !== null;
// ---- İstisna kartı (Soru 129, 131 a): lotsuz kart, lotsuz düşümleri ve lota bağlanması --------------------------------------------
export const acikIstisnaKarti = (db: Db, uretimEmriId: number, malzemeId: number): Promise<RefakatPartisiHam | null> =>
  db.tek(`${REFAKAT_SECIMI} WHERE r.uretim_emri_id = $1 AND r.malzeme_id = $2 AND r.parti_id IS NULL AND r.durum = 'acik' AND r.birlestigi_refakat_partisi_id IS NULL AND r.lot_no IS NULL`,
    [uretimEmriId, malzemeId]);
export const istisnaKartiAc = async (db: Db, r: { uretimEmriId: number; malzemeId: number; kisiId: number; adet?: number | null }): Promise<number | null> => {
  await islemKilidiAl(db, 'stok_refakat_partisi', r.uretimEmriId);
  return (await db.tek<{ id: number }>(
    `INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, parti_id, acan_kisi_id, adet)
     SELECT $1, COALESCE(max(sira), 0) + 1, $2, NULL, $3, $4 FROM stok_refakat_partisi WHERE uretim_emri_id = $1
     ON CONFLICT (uretim_emri_id, malzeme_id) WHERE parti_id IS NULL AND durum = 'acik' AND birlestigi_refakat_partisi_id IS NULL AND lot_no IS NULL DO NOTHING RETURNING id`,
    [r.uretimEmriId, r.malzemeId, r.kisiId, r.adet ?? null]))?.id ?? null;
};
export const istisnaDusumuYaz = async (db: Db, refakatPartisiId: number, hareketId: number): Promise<void> => {
  await db.sorgu('INSERT INTO stok_refakat_istisna_dusumu (refakat_partisi_id, hareket_id) VALUES ($1, $2)', [refakatPartisiId, hareketId]);
};
export const istisnaDusumuMu = async (db: Db, hareketId: number): Promise<boolean> =>
  (await db.tek('SELECT 1 FROM stok_refakat_istisna_dusumu WHERE hareket_id = $1 AND lot_hareket_id IS NULL', [hareketId])) !== null;
// Sayım düzeltmesi lotsuz düşümü geri alınca bağ ya kalan çıkışa taşınır ya da (tamamı geri alındıysa ve bağlanmadıysa) silinir.
export const istisnaDusumuTasi = async (db: Db, hareketId: number, yeniHareketId: number | null): Promise<void> => {
  if (yeniHareketId === null) await db.sorgu('DELETE FROM stok_refakat_istisna_dusumu WHERE hareket_id = $1 AND lot_hareket_id IS NULL', [hareketId]);
  else await db.sorgu('UPDATE stok_refakat_istisna_dusumu SET hareket_id = $2 WHERE hareket_id = $1 AND lot_hareket_id IS NULL', [hareketId, yeniHareketId]);
};
export interface IstisnaDusumuHam { id: number; hareketId: number; miktar: string; konumId: number; isEmriId: number | null; aciklama: string | null }
// Kartın bağlanmamış lotsuz düşümleri, eskiden yeniye.
export const istisnaDusumleri = (db: Db, refakatPartisiId: number): Promise<IstisnaDusumuHam[]> =>
  db.sorgu(
    `SELECT d.id, h.id AS "hareketId", h.miktar::text AS miktar, h.kaynak_konum_id AS "konumId", h.is_emri_id AS "isEmriId", h.aciklama
       FROM stok_refakat_istisna_dusumu d JOIN stok_hareketi h ON h.id = d.hareket_id
      WHERE d.refakat_partisi_id = $1 AND d.lot_hareket_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
      ORDER BY h.id`, [refakatPartisiId]);
export const istisnaDusumuBagla = async (db: Db, id: number, geriAlmaHareketId: number, lotHareketId: number): Promise<void> => {
  await db.sorgu('UPDATE stok_refakat_istisna_dusumu SET geri_alma_hareket_id = $2, lot_hareket_id = $3 WHERE id = $1', [id, geriAlmaHareketId, lotHareketId]);
};
export interface LotBekleyenKartHam { id: number; bekleyen: string }
// Lot bekleyen kartlar: açık, birleşmemiş, lotsuz kartlar ve bağlanmamış lotsuz düşüm toplamı.
export const lotBekleyenKartlar = (db: Db): Promise<LotBekleyenKartHam[]> =>
  db.sorgu(
    `SELECT r.id, COALESCE((SELECT sum(h.miktar) FROM stok_refakat_istisna_dusumu d JOIN stok_hareketi h ON h.id = d.hareket_id
                             WHERE d.refakat_partisi_id = r.id AND d.lot_hareket_id IS NULL
                               AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)), 0)::text AS bekleyen
       FROM stok_refakat_partisi r
      WHERE r.parti_id IS NULL AND r.durum = 'acik' AND r.birlestigi_refakat_partisi_id IS NULL
      ORDER BY r.kayit_zamani, r.id`);
export const refakatLotaBagla = (db: Db, id: number, partiId: number, kisiId: number): Promise<{ id: number } | null> =>
  db.tek(
    `UPDATE stok_refakat_partisi SET parti_id = $2, lota_baglayan_kisi_id = $3, lota_baglanma_zamani = now(), surum = surum + 1
      WHERE id = $1 AND parti_id IS NULL AND durum = 'acik' AND birlestigi_refakat_partisi_id IS NULL RETURNING id`, [id, partiId, kisiId]);
// Lotun bağlamada düşülebilecek serbest bakiyesi (yoldaki teslime ayrılan düşülür): tercih edilen konum önce, sonra en eski giriş.
// Hurda, karantina, sevkiyat, fason ve yolda konumları alınmaz.
export const lotunBaglamaBakiyeleri = (db: Db, partiId: number, tercihKonumId: number): Promise<{ konumId: number; serbest: string }[]> =>
  db.sorgu(
    `SELECT b.konum_id AS "konumId",
            (b.miktar - COALESCE((SELECT sum(t.miktar) FROM stok_teslim t WHERE t.durum = 'yolda' AND t.kaynak_konum_id = b.konum_id AND t.malzeme_id = b.malzeme_id
                                  AND t.parti_id = b.parti_id AND t.statu_id IS NULL AND t.kalite_durumu = b.kalite_durumu), 0))::text AS serbest
       FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id
      WHERE b.parti_id = $1 AND b.statu_id IS NULL AND b.kalite_durumu = 'serbest' AND b.miktar > 0
        AND k.tur NOT IN ('fason', 'yolda', ${AYRILMIS_SQL})
      ORDER BY (b.konum_id = $2) DESC, b.ilk_giris NULLS LAST, b.id`, [partiId, tercihKonumId]);
// Partinin emrine o lottan yoldaki teslimler; alan taraf kartı okutunca bunlardan kendisine geleni alır (Soru 118 a).
export const refakatYoldakiTeslimleri = (db: Db, uretimEmriId: number, partiId: number): Promise<TeslimHam[]> =>
  db.sorgu(`${TESLIM_SECIMI} WHERE t.durum = 'yolda' AND t.uretim_emri_id = $1 AND t.parti_id = $2 ORDER BY t.gonderim, t.id`, [uretimEmriId, partiId]);
// Lotun, açık refakat kartı olan emre yoldaki teslimleri: alan taraf lotu değil kartı okutur (kullanıcı akışı 14:16).
export const kartliYoldakiTeslimler = (db: Db, partiId: number): Promise<TeslimHam[]> =>
  db.sorgu(`${TESLIM_SECIMI} JOIN stok_refakat_partisi r ON r.uretim_emri_id = t.uretim_emri_id AND r.parti_id = t.parti_id AND r.durum = 'acik'
    WHERE t.durum = 'yolda' AND t.parti_id = $1 ORDER BY t.gonderim, t.id`, [partiId]);

// Kartın satırları (Soru 128): kartla verilen lotun üretim yerlerindeki (istasyon, üretim çıkışı, ara alan, fason) ve kartın üretim
// partilerinin her yerdeki artı bakiyesi; depodaki lot henüz karta verilmemiştir. yolda, o satırdan gönderilmiş ama alınmamış kısım.
export interface KartSatiriHam {
  konumId: number; konumKod: string; konumAd: string | null; konumTur: KonumTuru; istasyonId: number | null; malzemeId: number; partiId: number; lotNo: string;
  statuId: number | null; kaliteDurumu: KaliteDurumu; miktar: string; yolda: string;
}
// 4620 D3: üretim lotunda yalnız lotun kendi partileri; kaynak lot (LT) satırı karta yazılmaz (Risk D3 koşul 1).
export const kartSatirlari = (db: Db, kartId: number): Promise<KartSatiriHam[]> =>
  db.sorgu(
    `SELECT b.konum_id AS "konumId", k.kod AS "konumKod", k.ad AS "konumAd", k.tur AS "konumTur", k.istasyon_id AS "istasyonId", b.malzeme_id AS "malzemeId",
            b.parti_id AS "partiId", p.lot_no AS "lotNo", b.statu_id AS "statuId", b.kalite_durumu AS "kaliteDurumu", sum(b.miktar)::text AS miktar,
            COALESCE((SELECT sum(t.miktar) FROM stok_teslim t WHERE t.durum = 'yolda' AND t.kaynak_konum_id = b.konum_id AND t.malzeme_id = b.malzeme_id
                       AND t.parti_id = b.parti_id AND t.statu_id IS NOT DISTINCT FROM b.statu_id AND t.kalite_durumu = b.kalite_durumu), 0)::text AS yolda
       FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id JOIN stok_parti p ON p.id = b.parti_id
      WHERE b.miktar > 0
        AND (p.refakat_partisi_id = $1
             OR (b.parti_id = (SELECT r.parti_id FROM stok_refakat_partisi r WHERE r.id = $1 AND r.lot_no IS NULL) AND k.tur IN ('istasyon', 'uretim_cikisi', 'ara_alan', 'fason', 'yolda')))
      GROUP BY b.konum_id, k.kod, k.ad, k.tur, k.istasyon_id, b.malzeme_id, b.parti_id, p.lot_no, p.refakat_partisi_id, b.statu_id, b.kalite_durumu
      ORDER BY (p.refakat_partisi_id IS NULL) DESC, b.statu_id NULLS FIRST, k.kod`, [kartId]);

// 3337-2 a: iş adımının kartla ya da gerekçeyle ilk başlatması; yalnız eklenir.
export const refakatBaslatmaYaz = (db: Db, g: {
  uretimEmriId: number; isEmriId: number; refakatPartisiId: number | null; gerekce: string | null; kaynak: 'okutuldu' | 'sistem' | null; kisiId: number; istasyonId: number; an: string | null;
}): Promise<unknown> =>
  db.sorgu(
    `INSERT INTO stok_refakat_baslatma (uretim_emri_id, is_emri_id, refakat_partisi_id, gerekce, kisi_id, istasyon_id, zaman, kaynak)
     VALUES ($1, $2, $3, $4, $5, $6, COALESCE($7::timestamptz, now()), $8)`,
    [g.uretimEmriId, g.isEmriId, g.refakatPartisiId, g.gerekce, g.kisiId, g.istasyonId, g.an, g.kaynak],
  );
// 4706: iş emrinin başlatıldığı kartların partileri. Numaralı lotta yalnız kendi partileri (4753): ayrıldığı mal kabul lotunun kalanı lotun değildir.
// okutuldu: kartı kişi okuttu ya da kaynağı yazılmamış eski kayıttır.
export const baslatmaPartileri = (db: Db, isEmriId: number): Promise<{ id: number; okutuldu: boolean }[]> =>
  db.sorgu<{ id: number; okutuldu: boolean }>(
    `WITH kart AS (SELECT refakat_partisi_id AS id, bool_or(kaynak IS DISTINCT FROM 'sistem') AS okutuldu FROM stok_refakat_baslatma WHERE is_emri_id = $1 AND refakat_partisi_id IS NOT NULL GROUP BY 1)
     SELECT r.parti_id::int AS id, kart.okutuldu FROM stok_refakat_partisi r JOIN kart ON kart.id = r.id WHERE r.parti_id IS NOT NULL AND r.lot_no IS NULL
     UNION SELECT p.id::int, kart.okutuldu FROM stok_parti p JOIN kart ON kart.id = p.refakat_partisi_id`, [isEmriId]);
// Emirlere verilmiş kartlardan, işlenmemiş malzemesi bu konumda duran ama hiçbiri kullanılabilir olmayanlar.
export const uygunsuzMalzemeliKartlar = (
  db: Db, g: { emirler: readonly number[]; konumId: number; malzemeIdler: readonly number[] },
): Promise<{ id: number; uretimLotNo: string | null; malzemeId: number; red: boolean; bekleyen: boolean }[]> =>
  db.sorgu(
    `WITH kart AS (SELECT id, parti_id, lot_no FROM stok_refakat_partisi WHERE uretim_emri_id = ANY($1) AND durum = 'acik' AND birlestigi_refakat_partisi_id IS NULL),
          lot AS (SELECT id, lot_no, parti_id FROM kart WHERE lot_no IS NULL AND parti_id IS NOT NULL
                  UNION SELECT kart.id, kart.lot_no, p.id FROM stok_parti p JOIN kart ON kart.id = p.refakat_partisi_id)
     SELECT lot.id::int, lot.lot_no AS "uretimLotNo", b.malzeme_id::int AS "malzemeId", bool_or(b.kalite_durumu = 'red') AS red, bool_or(b.kalite_durumu = 'karar_bekliyor') AS bekleyen
       FROM lot JOIN stok_bakiye b ON b.parti_id = lot.parti_id
      WHERE b.konum_id = $2 AND b.malzeme_id = ANY($3) AND b.statu_id IS NULL AND b.miktar > 0
      GROUP BY 1, 2, 3 HAVING bool_and(b.kalite_durumu IN ('red', 'karar_bekliyor')) ORDER BY 1`, [g.emirler, g.konumId, g.malzemeIdler]);
// Kartın kendi partisi (üretim lotunun malzemesi ya da kartla sayılmış parça) bu konumda duran kartlar.
export const konumdakiPartiliKartlar = async (db: Db, kartIdler: readonly number[], konumId: number): Promise<number[]> =>
  (await db.sorgu<{ id: number }>(
    `SELECT DISTINCT p.refakat_partisi_id AS id FROM stok_parti p JOIN stok_bakiye b ON b.parti_id = p.id AND b.konum_id = $2 AND b.miktar > 0
      WHERE p.refakat_partisi_id = ANY($1::int[])`, [kartIdler, konumId])).map((x) => x.id);
// Lot bekleyen (istisna) kart: malzemesi lotsuzdur, kimin olduğunu bakiye söylemez; emre bu konumda teslim alınmış lotsuz kayıt aranır.
export const konumaLotsuzGelenKartlar = async (db: Db, kartIdler: readonly number[], konumId: number): Promise<number[]> =>
  (await db.sorgu<{ id: number }>(
    `SELECT r.id FROM stok_refakat_partisi r
      WHERE r.id = ANY($1::int[]) AND r.lot_no IS NULL AND r.parti_id IS NULL
        AND EXISTS (SELECT 1 FROM stok_teslim t WHERE t.uretim_emri_id = r.uretim_emri_id AND t.malzeme_id = r.malzeme_id AND t.parti_id IS NULL
                       AND t.hedef_konum_id = $2 AND t.durum = 'teslim')
        AND EXISTS (SELECT 1 FROM stok_bakiye b WHERE b.malzeme_id = r.malzeme_id AND b.parti_id IS NULL AND b.konum_id = $2 AND b.miktar > 0)`,
    [kartIdler, konumId])).map((x) => x.id);
export const emrinKartsizPartisiKonumda = async (db: Db, emirler: readonly number[], konumId: number): Promise<boolean> =>
  (await db.tek<{ var: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM stok_parti p JOIN stok_bakiye b ON b.parti_id = p.id AND b.konum_id = $2 AND b.miktar > 0
                     WHERE p.uretim_emri_id = ANY($1::int[]) AND p.refakat_partisi_id IS NULL) AS var`, [emirler, konumId]))?.var ?? false;
// 4494 D2: emrin bu malzemede kullandığı mal kabul lotları (üretim çıktısı ve kart partisi değil): emre yazılmış, geri alınmamış hareketlerin
// ve emrin iptal edilmemiş teslimlerinin partileri. Kart lotu yalnız bu küme tek elemanlıysa çıkarılır.
export const emrinMalKabulLotlari = async (db: Db, uretimEmriId: number, malzemeId: number): Promise<number[]> =>
  (await db.sorgu<{ id: number }>(
    `SELECT DISTINCT p.id FROM stok_parti p
      WHERE p.malzeme_id = $2 AND p.uretim_emri_id IS NULL AND p.refakat_partisi_id IS NULL
        AND (EXISTS (SELECT 1 FROM stok_hareketi h WHERE h.parti_id = p.id AND h.uretim_emri_id = $1 AND h.malzeme_id = $2 AND h.tur <> 'geri_alma'
                       AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id))
          OR EXISTS (SELECT 1 FROM stok_teslim t WHERE t.parti_id = p.id AND t.uretim_emri_id = $1 AND t.malzeme_id = $2 AND t.durum <> 'iptal'))
      ORDER BY p.id`, [uretimEmriId, malzemeId])).map((x) => x.id);
