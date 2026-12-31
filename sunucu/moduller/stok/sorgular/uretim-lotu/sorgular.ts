import type { Db } from '#cekirdek/db.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { AYRILAN_REDDI, ayrilanReddiAciklamasi } from '../../red-paylari-kurallar.ts';
import { TESLIM_SECIMI } from '../ortak/sorgular.ts';
import type { TeslimHam } from '../teslim/sorgular.ts';
import { BIRLIKTE_TUTULDU } from '../../hatali-pay-kurallar.ts';

// 4620: üretim lotu = numaralı refakat partisi (lot_no dolu). Eski kartlar (lot_no boş) bu listeye girmez.
export interface UretimLotuHam {
  id: number; lotNo: string; kokLotNo: string | null; uretimEmriId: number; malzemeId: number; kaynakLotNo: string | null;
  mamulRevizyonu: string | null; adet: number | null; durum: 'acik' | 'iptal' | 'birlesti'; kayitZamani: string;
  rotaRevizyonuId: number | null; atlananAdimlar: number[];
  // 4620 D5d: -K lotunun kalite kararı (kararsızken null).
  kaliteKarari: KaliteKarariLotu | null;
  // 4771: lot başka emre devredildiyse (soy 'devir') devraldığı lotun numarası; "birleşti" durumu ikisinde de aynıdır.
  devredildigi: string | null;
}
export type KaliteKarariLotu = 'hurda' | 'red' | 'rework' | 'kabul' | 'sartli_kabul';
export const uretimLotlariListe = (db: Db, sinir: number): Promise<UretimLotuHam[]> =>
  db.sorgu(`SELECT r.id, r.lot_no AS "lotNo", k.lot_no AS "kokLotNo", r.uretim_emri_id AS "uretimEmriId", r.malzeme_id AS "malzemeId",
      p.lot_no AS "kaynakLotNo", r.mamul_revizyonu AS "mamulRevizyonu", r.adet,
      CASE WHEN r.durum = 'acik' AND r.birlestigi_refakat_partisi_id IS NOT NULL THEN 'birlesti' ELSE r.durum END AS durum, ${zamanMetni('r.kayit_zamani')} AS "kayitZamani",
      r.kalite_karari AS "kaliteKarari", r.rota_revizyonu_id AS "rotaRevizyonuId", r.atlanan_adimlar AS "atlananAdimlar", dv.lot_no AS devredildigi
    FROM stok_refakat_partisi r
    LEFT JOIN stok_refakat_partisi k ON k.id = r.kok_refakat_partisi_id
    LEFT JOIN stok_parti p ON p.id = r.parti_id
    LEFT JOIN LATERAL (SELECT a.lot_no FROM stok_uretim_lotu_soyu s JOIN stok_refakat_partisi a ON a.id = s.alt_refakat_partisi_id
                        WHERE s.ust_refakat_partisi_id = r.id AND s.tur = 'devir' AND a.id = r.birlestigi_refakat_partisi_id ORDER BY s.id LIMIT 1) dv ON true
    WHERE r.lot_no IS NOT NULL
    ORDER BY r.kayit_zamani DESC, r.id DESC
    LIMIT $1`, [sinir]);
// 4620 D7e: listedeki lotların şimdiki hâli, lotun kendi partilerinin (T2) artı bakiyesinden: yer, statü (son OP), kalite. Tek sorgu.
export interface UretimLotuStokHam { lotId: number; malzemeId: number; konumId: number; konumKod: string; partiId: number; statuId: number | null; kaliteDurumu: KaliteDurumu; miktar: string }
export const uretimLotlariStogu = (db: Db, lotIdler: readonly number[]): Promise<UretimLotuStokHam[]> =>
  lotIdler.length === 0 ? Promise.resolve([]) : db.sorgu(
    `SELECT p.refakat_partisi_id AS "lotId", b.malzeme_id AS "malzemeId", b.konum_id AS "konumId", k.kod AS "konumKod", p.id::int AS "partiId", b.statu_id AS "statuId",
        b.kalite_durumu AS "kaliteDurumu", b.miktar::text AS miktar
       FROM stok_parti p JOIN stok_bakiye b ON b.parti_id = p.id JOIN stok_konum k ON k.id = b.konum_id
      WHERE p.refakat_partisi_id = ANY($1::int[]) AND b.miktar > 0
      ORDER BY p.refakat_partisi_id, p.id, b.ilk_giris, b.id`, [lotIdler]);
// 5427: partilerin numaralı lotu; lotsuz partide satır yoktur.
export interface PartininLotuHam { partiId: number; lotId: number; lotNo: string; kaliteKarari: string | null; kayitli: boolean }
export const partilerinLotlari = (db: Db, partiIdler: readonly number[]): Promise<PartininLotuHam[]> =>
  partiIdler.length === 0 ? Promise.resolve([]) : db.sorgu(
    `SELECT p.id::int AS "partiId", r.id::int AS "lotId", r.lot_no AS "lotNo", r.kalite_karari AS "kaliteKarari", r.hatali_kaydi_id IS NOT NULL AS kayitli
       FROM stok_parti p JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id WHERE p.id = ANY($1::int[]) AND r.lot_no IS NOT NULL ORDER BY p.id`, [[...partiIdler]]);
// 5427: hatalı ayrıldıktan sonra lottan elle çıkarılan ya da sayımda eksik bulunan (geri alınmamış) parça; varsa son yazılanın türü.
export const hatalidanSonraCikan = async (db: Db, lotId: number, kayitIdler: readonly number[]): Promise<'sayim' | 'cikis' | null> =>
  (await db.tek<{ tur: 'sayim' | 'cikis' }>(
    `SELECT CASE h.tur WHEN 'sayim_eksik' THEN 'sayim' ELSE 'cikis' END AS tur FROM stok_hareketi h JOIN stok_parti p ON p.id = h.parti_id
      WHERE p.refakat_partisi_id = $1 AND (h.tur = 'sayim_eksik' OR (h.tur = 'cikis' AND h.cikis_nedeni IN ('fire', 'numune', 'diger') AND h.is_emri_id IS NULL))
        AND h.zaman >= (SELECT min(r.kayit_zamani) FROM stok_refakat_partisi r WHERE r.hatali_kaydi_id = ANY($2::int[]))
        AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
      ORDER BY h.id DESC LIMIT 1`, [lotId, [...kayitIdler]]))?.tur ?? null;
// 4655: emirlerin açık (iptal ve birleşmiş olmayan) üretim lotları; Üretim emri işleri adetlerin yerini bunlardan okur.
export const emirlerinAcikLotlari = (db: Db, emirIdler: readonly number[]): Promise<{ id: number; uretimEmriId: number }[]> =>
  emirIdler.length === 0 ? Promise.resolve([]) : db.sorgu(
    `SELECT id, uretim_emri_id AS "uretimEmriId" FROM stok_refakat_partisi
      WHERE uretim_emri_id = ANY($1::int[]) AND lot_no IS NOT NULL AND durum = 'acik' AND birlestigi_refakat_partisi_id IS NULL
      ORDER BY uretim_emri_id, id`, [[...new Set(emirIdler)]]);
// Listedeki lotların yoldaki teslimi (lot yoldayken ikinci teslim açılmaz, T4: lot başına en çok bir).
export const uretimLotlariYoldaki = (db: Db, lotIdler: readonly number[]): Promise<{ lotId: number; teslimNo: string; hedefKod: string | null }[]> =>
  lotIdler.length === 0 ? Promise.resolve([]) : db.sorgu(
    `SELECT DISTINCT ON (p.refakat_partisi_id) p.refakat_partisi_id AS "lotId", t.no AS "teslimNo", k.kod AS "hedefKod"
       FROM stok_teslim t JOIN stok_parti p ON p.id = t.parti_id LEFT JOIN stok_konum k ON k.id = t.hedef_konum_id
      WHERE p.refakat_partisi_id = ANY($1::int[]) AND t.durum = 'yolda'
      ORDER BY p.refakat_partisi_id, t.id`, [lotIdler]);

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
// Emrin kart ve lot sırası; işlem sonunda bırakılır, aynı işlemde yeniden alınabilir.
export const emirLotKilidi = (db: Db, uretimEmriId: number): Promise<void> => islemKilidiAl(db, 'stok_refakat_partisi', uretimEmriId);
// Lot doğumu: emir başına sıra (eski kartlarla aynı sayaç; kilit işlem sonunda bırakılır). Çakışmada null (eşzamanlı ikinci doğum).
export const uretimLotuAc = async (db: Db, r: {
  lotNo: string; uretimEmriId: number; malzemeId: number; partiId: number | null; kisiId: number; adet: number | null;
  rotaRevizyonuId: number | null; mamulRevizyonu: string | null; toplamaAdimiId: number | null;
}): Promise<number | null> => {
  await emirLotKilidi(db, r.uretimEmriId);
  return (await db.tek<{ id: number }>(
    `INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, parti_id, acan_kisi_id, adet, lot_no, rota_revizyonu_id, mamul_revizyonu, toplama_adimi_id)
     SELECT $1, COALESCE(max(sira), 0) + 1, $2, $3, $4, $5, $6, $7, $8, $9 FROM stok_refakat_partisi WHERE uretim_emri_id = $1
     ON CONFLICT (toplama_adimi_id, uretim_emri_id) WHERE toplama_adimi_id IS NOT NULL DO NOTHING RETURNING id`,
    [r.uretimEmriId, r.malzemeId, r.partiId, r.kisiId, r.adet, r.lotNo, r.rotaRevizyonuId, r.mamulRevizyonu, r.toplamaAdimiId]))?.id ?? null;
};
// 5473: sayımla doğan, malzemesini bekleyen lot. Henüz hiç malzeme bağlanmamıştır (kaynağı ve kendi partisi yok) ya da ilk malzemesi
// bağlanmış (lota_baglanma_zamani) ama işin eksisi sürmektedir; ikincisini çağıran eksiye bakarak ayırır.
export const malzemeBekleyenLotlar = (db: Db, uretimEmriId: number, malzemeId: number): Promise<{ id: number; lotNo: string; bos: boolean; tamam: boolean }[]> =>
  db.sorgu(
    `SELECT r.id, r.lot_no AS "lotNo", r.parti_id IS NULL AS bos, r.adet IS NOT NULL AS tamam FROM stok_refakat_partisi r
      WHERE r.uretim_emri_id = $1 AND r.malzeme_id = $2 AND r.lot_no IS NOT NULL AND r.kok_refakat_partisi_id IS NULL AND r.durum = 'acik' AND r.birlestigi_refakat_partisi_id IS NULL
        AND (r.lota_baglanma_zamani IS NOT NULL OR (r.parti_id IS NULL AND NOT EXISTS (SELECT 1 FROM stok_parti p WHERE p.refakat_partisi_id = r.id AND p.malzeme_id = r.malzeme_id)))
      ORDER BY r.id`, [uretimEmriId, malzemeId]);
export const bosLotMalzemeleri = async (db: Db, uretimEmriId: number): Promise<number[]> =>
  (await db.sorgu<{ id: number }>(
    `SELECT DISTINCT malzeme_id::int AS id FROM stok_refakat_partisi r WHERE uretim_emri_id = $1 AND lot_no IS NOT NULL AND parti_id IS NULL AND durum = 'acik'
        AND NOT EXISTS (SELECT 1 FROM stok_parti p WHERE p.refakat_partisi_id = r.id) ORDER BY 1`, [uretimEmriId])).map((x) => x.id);
export const bosLotuIptalEt = async (db: Db, id: number, kisiId: number): Promise<void> => {
  await db.sorgu(
    `UPDATE stok_refakat_partisi r SET durum = 'iptal', iptal_eden_kisi_id = $2, iptal_zamani = now(), surum = surum + 1
      WHERE id = $1 AND durum = 'acik' AND parti_id IS NULL AND NOT EXISTS (SELECT 1 FROM stok_parti p WHERE p.refakat_partisi_id = r.id)`, [id, kisiId]);
};
export const lotunHamiDuruyor = async (db: Db, id: number): Promise<boolean> =>
  (await db.tek<{ var: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM stok_parti p JOIN stok_bakiye b ON b.parti_id = p.id
      WHERE p.refakat_partisi_id = $1 AND b.malzeme_id = p.malzeme_id AND b.statu_id IS NULL AND b.miktar > 0) AS var`, [id]))!.var;
// Sayımla doğmuş, malzemesi bağlanmış ama kart adedi daha yazılmamış lotlar ve malzeme partileri.
export const adediYazilmamisLotlar = (db: Db, uretimEmriId: number, malzemeId: number | null): Promise<{ id: number; malzemeId: number; partiId: number }[]> =>
  db.sorgu(
    `SELECT r.id, r.malzeme_id AS "malzemeId", p.id AS "partiId" FROM stok_refakat_partisi r JOIN stok_parti p ON p.refakat_partisi_id = r.id AND p.malzeme_id = r.malzeme_id
      WHERE r.uretim_emri_id = $1 AND ($2::int IS NULL OR r.malzeme_id = $2) AND r.lot_no IS NOT NULL AND r.kok_refakat_partisi_id IS NULL AND r.durum = 'acik'
        AND r.lota_baglanma_zamani IS NOT NULL AND r.adet IS NULL ORDER BY r.id`, [uretimEmriId, malzemeId]);
// Kart adedi yalnız boşken yazılır: o ana kadar lota geçen ham malzemenin toplamından.
export const lotAdediYaz = async (db: Db, id: number, adet: number): Promise<void> => {
  await db.sorgu('UPDATE stok_refakat_partisi SET adet = $2, surum = surum + 1 WHERE id = $1 AND adet IS NULL', [id, adet]);
};
export const lotaToplamaAdimiYaz = async (db: Db, id: number, toplamaAdimiId: number): Promise<boolean> =>
  (await db.tek('UPDATE stok_refakat_partisi SET toplama_adimi_id = $2, surum = surum + 1 WHERE id = $1 AND toplama_adimi_id IS NULL RETURNING id', [id, toplamaAdimiId])) !== null;
export const lotaGecenHam = async (db: Db, partiId: number): Promise<string> =>
  (await db.tek<{ m: string }>(
    `SELECT COALESCE(sum(CASE WHEN hedef_parti_id = $1 THEN miktar ELSE -miktar END), 0)::text AS m FROM stok_hareketi
      WHERE tur = 'transfer' AND $1 IN (parti_id, hedef_parti_id) AND hedef_parti_id IS NOT NULL AND parti_id <> hedef_parti_id AND kaynak_statu_id IS NULL`, [partiId]))!.m;
// İşe bu malzemeden hiç hareket yazılmamış mı; elle verilen malzeme de harekettir.
export const isinMalzemesiHareketsiz = async (db: Db, uretimEmriId: number, malzemeId: number): Promise<boolean> =>
  (await db.tek<{ yok: boolean }>(
    'SELECT NOT EXISTS (SELECT 1 FROM stok_hareketi WHERE uretim_emri_id = $1 AND malzeme_id = $2) AS yok', [uretimEmriId, malzemeId]))!.yok;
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
// Emirlerin parça partileri ve lotlarının kalite kararı.
export const emirPartiLotlari = (db: Db, emirIdler: readonly number[]): Promise<{ lotNo: string; kaliteKarari: string | null }[]> =>
  db.sorgu(`SELECT p.lot_no AS "lotNo", r.kalite_karari AS "kaliteKarari" FROM stok_parti p LEFT JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id
             WHERE p.uretim_emri_id = ANY($1::int[]) ORDER BY p.id`, [emirIdler]);
// Üretim lotu partilerinin emri (parti -> emir); lot olmayan parti yoktur.
export const hammaddeLotEmirleri = async (db: Db, partiIdler: readonly number[]): Promise<Map<number, number>> =>
  partiIdler.length === 0 ? new Map() : new Map((await db.sorgu<{ id: number; emirId: number }>(
    `SELECT p.id, r.uretim_emri_id AS "emirId" FROM stok_parti p JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id
      WHERE p.id = ANY($1::bigint[]) AND r.lot_no IS NOT NULL`, [partiIdler])).map((x) => [Number(x.id), Number(x.emirId)]));
// 5594: üretim lotu partilerinin kartları.
export const lotPartilerininKartlari = (db: Db, partiIdler: readonly number[]): Promise<
  { partiId: number; lotNo: string; kaliteKarari: string | null; uretimEmriId: number; malzemeId: number }[]> =>
  partiIdler.length === 0 ? Promise.resolve([]) : db.sorgu(
    `SELECT p.id::int AS "partiId", r.lot_no AS "lotNo", r.kalite_karari AS "kaliteKarari", r.uretim_emri_id::int AS "uretimEmriId", r.malzeme_id::int AS "malzemeId"
       FROM stok_parti p JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id WHERE p.id = ANY($1::bigint[]) AND r.lot_no IS NOT NULL`, [partiIdler]);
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
// 4706: lotun kartındaki "gönderen": lotun alınmış son teslimi; hiç teslim edilmediyse lotu açan kişi.
export const lotunGelisi = async (db: Db, lotId: number): Promise<{ teslimId: number | null; kisiId: number }> =>
  (await db.tek<{ teslimId: number | null; kisiId: number }>(
    `SELECT (SELECT max(t.id) FROM stok_teslim t JOIN stok_parti p ON p.id = t.parti_id WHERE p.refakat_partisi_id = r.id AND t.durum = 'teslim')::int AS "teslimId",
            r.acan_kisi_id::int AS "kisiId" FROM stok_refakat_partisi r WHERE r.id = $1`, [lotId]))!;
// 4706: lotun kartıyla giden teslim (t takma adı): işlenmemiş malzemenin, lotun geçerli ilk teslimi. Basılacaklar'ın iki satır kaynağı da
// aynı koşulu okur; biri lotu, öteki teslimi gösterir, ikisi birden değil.
export const KARTLA_GIDER = `(t.statu_id IS NULL AND EXISTS (
  SELECT 1 FROM stok_parti kp JOIN stok_refakat_partisi kr ON kr.id = kp.refakat_partisi_id AND kr.lot_no IS NOT NULL
   WHERE kp.id = t.parti_id AND NOT EXISTS (
     SELECT 1 FROM stok_teslim ot JOIN stok_parti op ON op.id = ot.parti_id
      WHERE op.refakat_partisi_id = kr.id AND ot.id < t.id AND ot.durum IN ('yolda', 'teslim'))))`;
export const kartlaGidenler = (db: Db, teslimIdler: readonly number[]): Promise<{ teslimId: number; lotId: number; lotNo: string }[]> =>
  teslimIdler.length === 0 ? Promise.resolve([]) : db.sorgu(
    `SELECT t.id AS "teslimId", r.id AS "lotId", r.lot_no AS "lotNo"
       FROM stok_teslim t JOIN stok_parti p ON p.id = t.parti_id JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id
      WHERE t.id = ANY($1::int[]) AND t.durum IN ('yolda', 'teslim') AND ${KARTLA_GIDER}`, [[...teslimIdler]]);
// D4: partinin üretim lotu ve doğduğu hazırlık listesi (numarasız kartın partisinde ya da lotsuz partide null). D5 (Risk koşul 1):
// bölünerek doğan lotun hazırlık adımı yoktur; liste kökünden okunur.
export const partininUretimLotu = (db: Db, partiId: number): Promise<{ id: number; uretimEmriId: number; malzemeId: number; toplamaId: number | null } | null> =>
  db.tek(`SELECT r.id::int, r.uretim_emri_id::int AS "uretimEmriId", r.malzeme_id::int AS "malzemeId", a.toplama_id::int AS "toplamaId"
            FROM stok_parti p JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id AND r.lot_no IS NOT NULL
            JOIN stok_refakat_partisi k ON k.id = COALESCE(r.kok_refakat_partisi_id, r.id)
            LEFT JOIN stok_toplama_adimi a ON a.id = k.toplama_adimi_id
           WHERE p.id = $1`, [partiId]);
// D4 (Risk D4 koşul A): listenin bu emre bu malzemede doğurduğu lotlardan hazırlık konumunda stoğu kalan var mı (olaydan değil bakiyeden).
// D5 (Risk koşul 1): doğan lotların bölünerek doğan çocukları da sayılır (kökün bütün soyu).
export const hazirliktaLotKaldiMi = async (db: Db, g: { toplamaId: number; uretimEmriId: number; malzemeId: number; konumId: number }): Promise<boolean> =>
  (await db.tek<{ var: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM stok_refakat_partisi k JOIN stok_toplama_adimi a ON a.id = k.toplama_adimi_id
       JOIN stok_refakat_partisi r ON r.id = k.id OR r.kok_refakat_partisi_id = k.id
       JOIN stok_parti p ON p.refakat_partisi_id = r.id AND p.malzeme_id = r.malzeme_id
       JOIN stok_bakiye b ON b.parti_id = p.id AND b.konum_id = $4 AND b.miktar > 0
      WHERE a.toplama_id = $1 AND k.uretim_emri_id = $2 AND k.malzeme_id = $3) AS var`,
    [g.toplamaId, g.uretimEmriId, g.malzemeId, g.konumId]))?.var ?? false;

// ---- D5: bölme (KURGU 4620 madde 5, T1-T5) -----------------------------------------------------------------------------------
// Lotun kökü (kökte null). Kilitsiz okuma: kilit sırası kök -> lot (lotKilitle).
export const lotunKoku = async (db: Db, id: number): Promise<number | null> =>
  (await db.tek<{ kok: number | null }>('SELECT kok_refakat_partisi_id AS kok FROM stok_refakat_partisi WHERE id = $1', [id]))?.kok ?? null;
export interface KokSayacHam { id: number; lotNo: string; harf: number; k: number; h: number; w: number }
export const kokSayaclariKilitle = (db: Db, kokId: number, kilit = true): Promise<KokSayacHam | null> =>
  db.tek(`SELECT id, lot_no AS "lotNo", son_harf_sira AS harf, k_sira AS k, h_sira AS h, w_sira AS w
            FROM stok_refakat_partisi WHERE id = $1 AND lot_no IS NOT NULL${kilit ? ' FOR UPDATE' : ''}`, [kokId]);
export const kokSayaclariYaz = (db: Db, kokId: number, s: { harf: number; k: number; h: number; w: number }): Promise<unknown> =>
  db.sorgu('UPDATE stok_refakat_partisi SET son_harf_sira = $2, k_sira = $3, h_sira = $4, w_sira = $5, surum = surum + 1 WHERE id = $1',
    [kokId, s.harf, s.k, s.h, s.w]);
// Çocuk lot üstün doğarken donan bilgisini taşır (malzeme, kaynak LT, rota ve MM rev, atlanan adımlar); emri verilendir (kolda -W kolun, D7c),
// hazırlık adımı yalnız doğumda.
export const cocukLotAc = async (db: Db, c: { ustId: number; kokId: number; ek: string; lotNo: string; kisiId: number; adet: number | null; uretimEmriId: number }): Promise<number> => {
  await islemKilidiAl(db, 'stok_refakat_partisi', c.uretimEmriId);
  return (await db.tek<{ id: number }>(
    `INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, parti_id, acan_kisi_id, adet, lot_no, kok_refakat_partisi_id, ek,
       rota_revizyonu_id, mamul_revizyonu, atlanan_adimlar)
     SELECT $7::int, (SELECT COALESCE(max(sira), 0) + 1 FROM stok_refakat_partisi WHERE uretim_emri_id = $7::int), u.malzeme_id, u.parti_id,
       $2, $3, $4, $5, $6, u.rota_revizyonu_id, u.mamul_revizyonu, u.atlanan_adimlar
       FROM stok_refakat_partisi u WHERE u.id = $1 RETURNING id`,
    [c.ustId, c.kisiId, c.adet, c.lotNo, c.kokId, c.ek, c.uretimEmriId]))!.id;
};
export const soyYaz = (db: Db, s: { ustId: number; altId: number; tur: 'bolme' | 'birlesme' | 'karantina' | 'hurda' | 'rework' | 'devir'; miktar: string; kisiId: number }): Promise<unknown> =>
  db.sorgu('INSERT INTO stok_uretim_lotu_soyu (ust_refakat_partisi_id, alt_refakat_partisi_id, tur, miktar, kisi_id) VALUES ($1, $2, $3, $4, $5)',
    [s.ustId, s.altId, s.tur, s.miktar, s.kisiId]);
// 4694 b: numara değişimi soyda tek üstlü birleşmedir (elle birleştirmenin en az iki üstü olur). Zincir: lot ve numarası değişmeden önceki
// lotları; hatalı kaydı o lotların hangisine yazıldıysa parça bugünkü lottan düşer, kabul ya da iptalde ona döner.
export const NUMARA_ZINCIRI = (kok: string): string => `z(id, ata, derinlik) AS (
       ${kok}
       UNION ALL SELECT z.id, s.ust_refakat_partisi_id, z.derinlik + 1 FROM z JOIN stok_uretim_lotu_soyu s ON s.alt_refakat_partisi_id = z.ata AND s.tur = 'birlesme'
        WHERE z.derinlik < 1000 AND NOT EXISTS (SELECT 1 FROM stok_uretim_lotu_soyu b WHERE b.alt_refakat_partisi_id = z.ata AND b.tur = 'birlesme' AND b.id <> s.id))`;
// Numarası değişen kartlardan bugünkü kartına.
export const bugunkuKartlar = async (db: Db, idler: readonly number[]): Promise<Map<number, number>> =>
  new Map((await db.sorgu<{ id: number; bugunku: number }>(
    `WITH RECURSIVE z(id, son, derinlik) AS (
       SELECT x, x, 0 FROM unnest($1::int[]) x
       UNION ALL SELECT z.id, s.alt_refakat_partisi_id, z.derinlik + 1 FROM z JOIN stok_uretim_lotu_soyu s ON s.ust_refakat_partisi_id = z.son AND s.tur = 'birlesme'
        WHERE z.derinlik < 1000 AND NOT EXISTS (SELECT 1 FROM stok_uretim_lotu_soyu b WHERE b.alt_refakat_partisi_id = s.alt_refakat_partisi_id AND b.tur = 'birlesme' AND b.id <> s.id))
     SELECT DISTINCT ON (id) id, son AS bugunku FROM z ORDER BY id, derinlik DESC`, [[...idler]])).map((x) => [x.id, x.bugunku]));
// 4694: lotta kalan adet: doğum adedinden bölünüp giden ve kaliteye ayrılan düşer. İptal edilen ya da kabul edilen hatalı parça lota
// döndüğünden düşmez. Kart adedi yazılmamış lotta (ya da ayrılanın adedi bilinmiyorsa) null; stok hareketi yazılmaz, yalnız okunur.
export const lotKalanAdetleri = async (db: Db, idler: readonly number[]): Promise<Map<number, number | null>> =>
  new Map((idler.length === 0 ? [] : await db.sorgu<{ id: number; kalan: number | null }>(
    `WITH RECURSIVE ${NUMARA_ZINCIRI('SELECT id, id, 0 FROM stok_refakat_partisi WHERE id = ANY($1::int[])')}
     SELECT r.id, CASE WHEN r.adet IS NULL OR bool_or(c.id IS NOT NULL AND c.adet IS NULL) THEN NULL
                       ELSE greatest(r.adet - COALESCE(sum(c.adet), 0), 0)::int END AS kalan
       FROM z JOIN stok_refakat_partisi r ON r.id = z.id
       LEFT JOIN stok_uretim_lotu_soyu s ON s.ust_refakat_partisi_id = z.ata AND (s.tur = 'karantina' OR (s.tur = 'bolme' AND z.ata = z.id))
       LEFT JOIN stok_refakat_partisi c ON c.id = s.alt_refakat_partisi_id
             AND c.durum = 'acik' AND (s.tur = 'bolme' OR COALESCE(c.kalite_karari, '') NOT IN ('kabul', 'sartli_kabul'))
      GROUP BY r.id`, [[...idler]])).map((x) => [x.id, x.kalan]));
// 4694 b: numarası değişen lotun kart adedi: üst lotun doğum adedi eksi bölünüp giden. Hatalılar burada düşmez, zincirden okunur
// (lotKalanAdetleri): böylece sonradan kabul edilen parça bugünkü lota döner.
export const numaraDevirAdedi = async (db: Db, ustId: number): Promise<number | null> =>
  (await db.tek<{ adet: number | null }>(
    `SELECT CASE WHEN bool_or(c.id IS NOT NULL AND c.adet IS NULL) THEN NULL ELSE greatest(r.adet - COALESCE(sum(c.adet), 0), 1)::int END AS adet
       FROM stok_refakat_partisi r
       LEFT JOIN stok_uretim_lotu_soyu s ON s.ust_refakat_partisi_id = r.id AND s.tur = 'bolme'
       LEFT JOIN stok_refakat_partisi c ON c.id = s.alt_refakat_partisi_id AND c.durum = 'acik'
      WHERE r.id = $1 GROUP BY r.id`, [ustId]))?.adet ?? null;
// 4694: partinin bağlı olduğu üretim lotunun numarası; lot akışı dışındaki partide null.
export const partininUretimLotNo = async (db: Db, partiId: number): Promise<string | null> =>
  (await db.tek<{ no: string | null }>('SELECT r.lot_no AS no FROM stok_parti p JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id WHERE p.id = $1', [partiId]))?.no ?? null;
// 4694 b: emrin kapanmış (birleşmiş) lotlarından stoğu kalanlar ve aynı emirdeki bugünkü lotları: geri alınan sarf hareketin partisine,
// numarası değişmiş lota döner; oradan bugünkü lota taşınır.
export const stokluKapananLotlar = async (db: Db, uretimEmriId: number): Promise<number[]> =>
  (await db.sorgu<{ id: number }>(
    `SELECT r.id FROM stok_refakat_partisi r
      WHERE r.uretim_emri_id = $1 AND r.lot_no IS NOT NULL AND r.birlestigi_refakat_partisi_id IS NOT NULL
        AND EXISTS (SELECT 1 FROM stok_parti p JOIN stok_bakiye b ON b.parti_id = p.id WHERE p.refakat_partisi_id = r.id AND b.miktar > 0)
      ORDER BY r.id`, [uretimEmriId])).map((x) => x.id);
// ---- D5d: -K lotunun hatalı kaydı ve kalite kararı ------------------------------------------------------------------------------
export const karantinaBagla = (db: Db, lotId: number, hataliKaydiId: number): Promise<unknown> =>
  db.sorgu('UPDATE stok_refakat_partisi SET hatali_kaydi_id = $2 WHERE id = $1', [lotId, hataliKaydiId]);
// 4877: bölünen -K kaydını bırakır (bir kaydın tek lotu olur), yerine geçen lotlar onu gösterir.
export const karantinaBaginiCoz = (db: Db, lotId: number): Promise<unknown> =>
  db.sorgu('UPDATE stok_refakat_partisi SET hatali_kaydi_id = NULL WHERE id = $1', [lotId]);
export const bolunenLotuYaz = (db: Db, lotId: number, eskiId: number): Promise<unknown> =>
  db.sorgu('UPDATE stok_refakat_partisi SET bolunen_refakat_partisi_id = $2 WHERE id = $1', [lotId, eskiId]);
export const lotunHataliKaydi = async (db: Db, lotId: number): Promise<number | null> =>
  (await db.tek<{ id: number | null }>('SELECT hatali_kaydi_id AS id FROM stok_refakat_partisi WHERE id = $1', [lotId]))?.id ?? null;
// 5349: -H'deki payın ayrıldığı yer ve kalite, kalite başına ilki; bölünen -H'de zincirin başındaki ayırma. Kaynak ucu, zincirin dışından gelen ilk transferdir; ilk
// satır ilk ayrılanındır, pay o an iki kaliteden alındıysa kötüsününki: dönen parça kararsız serbest kalmaz.
export const hataliPayiKokeni = (db: Db, lotId: number): Promise<{ malzemeId: number; statuId: number | null; konumId: number; kalite: KaliteDurumu; partiId: number; lotId: number | null; takilan: boolean }[]> =>
  db.sorgu(`WITH RECURSIVE z(id) AS (
      SELECT $1::int UNION SELECT r.bolunen_refakat_partisi_id FROM z JOIN stok_refakat_partisi r ON r.id = z.id WHERE r.bolunen_refakat_partisi_id IS NOT NULL),
    p AS (SELECT id FROM stok_parti WHERE refakat_partisi_id IN (SELECT id FROM z))
    SELECT h.malzeme_id AS "malzemeId", h.hedef_statu_id AS "statuId", h.kaynak_konum_id AS "konumId", h.kaynak_kalite_durumu AS kalite, h.parti_id::int AS "partiId",
           (SELECT k.refakat_partisi_id::int FROM stok_parti k WHERE k.id = h.parti_id) AS "lotId", coalesce(h.aciklama LIKE '%${BIRLIKTE_TUTULDU}', false) AS takilan
      FROM (SELECT DISTINCT ON (h.malzeme_id, h.hedef_statu_id, h.kaynak_kalite_durumu) h.* FROM stok_hareketi h WHERE h.tur = 'transfer' AND h.hedef_parti_id IN (SELECT id FROM p) AND h.parti_id NOT IN (SELECT id FROM p)
     ORDER BY h.malzeme_id, h.hedef_statu_id, h.kaynak_kalite_durumu, h.zaman, h.id) h
     ORDER BY h.zaman, array_position(ARRAY['red', 'karar_bekliyor', 'sartli', 'serbest'], h.kaynak_kalite_durumu), h.id`, [lotId]);
// 5686, 5733: -H'ye (bölünmüşse bütün parçalarına) kırmızıdan ve şartlıdan ayrılıp henüz o kaliteye dönmemiş pay: üst lota öyle dönen ve reddedilen kırmızı düşülür.
export const hataliPayininHalleri = (db: Db, lotId: number): Promise<{ malzemeId: number; statuId: number | null; kalite: 'red' | 'sartli'; miktar: string }[]> =>
  db.sorgu(`WITH RECURSIVE ust(id) AS (
      SELECT $1::int UNION SELECT r.bolunen_refakat_partisi_id FROM ust JOIN stok_refakat_partisi r ON r.id = ust.id WHERE r.bolunen_refakat_partisi_id IS NOT NULL),
    aile(id) AS (SELECT id FROM ust UNION SELECT r.id FROM aile JOIN stok_refakat_partisi r ON r.bolunen_refakat_partisi_id = aile.id),
    p AS (SELECT id FROM stok_parti WHERE refakat_partisi_id IN (SELECT id FROM aile))
    SELECT h.malzeme_id AS "malzemeId", h.hedef_statu_id AS "statuId", k.kalite,
           SUM(CASE WHEN h.parti_id IN (SELECT id FROM p) THEN -h.miktar ELSE h.miktar END)::text AS miktar
      FROM stok_hareketi h JOIN (VALUES ('red'), ('sartli')) k(kalite)
        ON (h.tur = 'transfer' AND h.kaynak_kalite_durumu = k.kalite AND h.hedef_parti_id IN (SELECT id FROM p) AND h.parti_id NOT IN (SELECT id FROM p))
        OR (h.kaynak_kalite_durumu <> k.kalite AND h.hedef_kalite_durumu = k.kalite AND h.parti_id IN (SELECT id FROM p))
     GROUP BY h.malzeme_id, h.hedef_statu_id, k.kalite`, [lotId]);
// Payı -H'ye geçmiş kayıtlar. Bakiyeye bakılmaz: red parça sonradan çıkıp -H boşalsa da pay kaynağa dönmüş değildir.
export const payiAyrilanKayitlar = async (db: Db, kayitIdler: readonly number[]): Promise<number[]> =>
  kayitIdler.length === 0 ? [] : (await db.sorgu<{ id: number }>(
    `SELECT r.hatali_kaydi_id::int AS id FROM stok_refakat_partisi r
      WHERE r.hatali_kaydi_id = ANY($1::int[]) AND EXISTS (SELECT 1 FROM stok_parti p WHERE p.refakat_partisi_id = r.id)`, [[...kayitIdler]])).map((x) => x.id);
// 5717: hatalı kaydının payından serbestten çıkmış olan, malzeme ve hâl başına. ayrildi: pay hatalı parça ayrılırken kendi lotuna bütünüyle geçmiş.
// kirmizi: reddedilince serbestten kırmızıya alınan; lotunda: onun hatalı parçanın kendi lotuna geçeni. Şimdi duran kırmızıya bakılmaz: parça sonradan çıkmış olabilir.
export interface AyrilanCikani { kayitId: number; malzemeId: number; statuId: number | null; ayrildi: boolean; kirmizi: string; lotunda: string }
export const ayrilanReddiCikanlari = (db: Db, kayitIdler: readonly number[], malzemeIdler: readonly number[]): Promise<AyrilanCikani[]> =>
  kayitIdler.length === 0 || malzemeIdler.length === 0 ? Promise.resolve([]) : db.sorgu(
    `WITH k AS (SELECT * FROM unnest($1::int[], $3::text[]) AS k(id, aciklama)),
      x AS (
        SELECT k.id, h.malzeme_id, h.kaynak_statu_id AS statu_id, false AS ayrildi, h.miktar,
               EXISTS (SELECT 1 FROM stok_parti p JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id WHERE p.id = h.hedef_parti_id AND r.hatali_kaydi_id = k.id) AS lotunda FROM k JOIN stok_hareketi h ON h.aciklama = k.aciklama
         WHERE h.malzeme_id = ANY($2::int[]) AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
        UNION ALL
        SELECT k.id, h.malzeme_id, h.hedef_statu_id, true, 0, false FROM k JOIN stok_refakat_partisi r ON r.hatali_kaydi_id = k.id JOIN stok_parti p ON p.refakat_partisi_id = r.id
          JOIN stok_hareketi h ON h.hedef_parti_id = p.id AND h.aciklama <> k.aciklama WHERE p.malzeme_id = ANY($2::int[]))
     SELECT id AS "kayitId", malzeme_id AS "malzemeId", statu_id AS "statuId", bool_or(ayrildi) AS ayrildi, sum(miktar)::text AS kirmizi,
            COALESCE(sum(miktar) FILTER (WHERE lotunda), 0)::text AS lotunda FROM x GROUP BY 1, 2, 3`,
    [[...kayitIdler], [...malzemeIdler], kayitIdler.map(ayrilanReddiAciklamasi)]);
// 5736: verilenlerden, hatalı parçanın kendi lotunda olanlar.
export const hatalininPartileri = async (db: Db, partiIdler: readonly number[]): Promise<number[]> => (partiIdler.length === 0 ? [] : (await db.sorgu<{ id: number }>(
  'SELECT p.id::int AS id FROM stok_parti p JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id WHERE p.id = ANY($1::int[]) AND r.hatali_kaydi_id IS NOT NULL', [[...partiIdler]])).map((x) => x.id));
// 5736: kayıtların reddiyle, kendi lotuna geçmeden kırmızıya alınan.
export const ayrilanKirmizisi = async (db: Db, g: { malzemeId: number; statuId: number | null; kayitIdler: readonly number[] }): Promise<string> => (await db.tek<{ miktar: string }>(
  `SELECT COALESCE(sum(h.miktar), 0)::text AS miktar FROM stok_hareketi h LEFT JOIN stok_parti p ON p.id = COALESCE(h.hedef_parti_id, h.parti_id) LEFT JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id
    WHERE h.aciklama = ANY($3::text[]) AND h.malzeme_id = $1 AND h.hedef_statu_id IS NOT DISTINCT FROM $2::int AND h.hedef_kalite_durumu = 'red' AND r.hatali_kaydi_id IS NULL
      AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)`, [g.malzemeId, g.statuId, g.kayitIdler.map(ayrilanReddiAciklamasi)]))!.miktar;
// Konumda, hatalı kaydının reddiyle kırmızıya alınmış ve orada duran miktar (lot başına). Elle çıkan ya da kalitesi değişen düşer.
export const ayrilanReddiDuran = (db: Db, malzemeId: number, statuId: number | null, konumIdler: readonly number[]): Promise<{ konumId: number; partiId: number | null; miktar: string }[]> => db.sorgu(
  `WITH giren AS (
     SELECT h.hedef_konum_id AS konum, COALESCE(h.hedef_parti_id, h.parti_id) AS parti, min(h.id) AS ilk, sum(h.miktar) AS miktar FROM stok_hareketi h
      WHERE h.malzeme_id = $1 AND h.hedef_konum_id = ANY($3::int[]) AND h.hedef_statu_id IS NOT DISTINCT FROM $2::int AND h.hedef_kalite_durumu = 'red' AND starts_with(h.aciklama, $4::text)
        AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id) GROUP BY 1, 2)
   SELECT g.konum AS "konumId", g.parti::int AS "partiId", (g.miktar - COALESCE((SELECT sum(c.miktar) FROM stok_hareketi c
            WHERE c.malzeme_id = $1 AND c.kaynak_konum_id = g.konum AND c.parti_id IS NOT DISTINCT FROM g.parti AND c.kaynak_statu_id IS NOT DISTINCT FROM $2::int AND c.kaynak_kalite_durumu = 'red'
              AND c.is_emri_id IS NULL AND c.id > g.ilk AND NOT EXISTS (SELECT 1 FROM stok_hareketi t WHERE t.geri_alinan_id = c.id)), 0))::text AS miktar FROM giren g`,
  [malzemeId, statuId, [...konumIdler], AYRILAN_REDDI]);
// 5349: kaydın lotundan kaliteye giden, alınmamış teslimler (girdi başına bir). Lot bölününce yeni lotun teslimi kendisinindir.
export const hataliYoldakiTeslimler = (db: Db, kayitId: number, kilit = false): Promise<TeslimHam[]> =>
  db.sorgu(`${TESLIM_SECIMI} WHERE t.durum = 'yolda' AND (t.uretim_emri_id, t.parti_id) IN (
      SELECT r.uretim_emri_id, p.id FROM stok_refakat_partisi r JOIN stok_parti p ON p.refakat_partisi_id = r.id WHERE r.hatali_kaydi_id = $1)
    ORDER BY t.id${kilit ? ' FOR UPDATE OF t' : ''}`, [kayitId]);
// Kaydın lotu ve payının durduğu yerler; payı ayrılmamış lotta tek satır, yeri boş.
export interface HataliPayYeri {
  kayitId: number; karar: string | null; konumId: number | null; konumTuru: string | null; konumAd: string | null; istasyonId: number | null; hedefAd: string | null; hedefIstasyonId: number | null;
  teslimNo: string | null; teslimId: number | null; teslimSurum: number | null; gonderim: string | null; alinma: string | null;
}
export const hataliPayYerleri = (db: Db, kayitIdler: readonly number[]): Promise<HataliPayYeri[]> =>
  kayitIdler.length === 0 ? Promise.resolve([]) : db.sorgu(
    `SELECT r.hatali_kaydi_id::int AS "kayitId", r.kalite_karari AS karar, b.konum_id AS "konumId", k.tur AS "konumTuru", COALESCE(k.ad, k.kod) AS "konumAd", k.istasyon_id AS "istasyonId",
            COALESCE(h.ad, h.kod) AS "hedefAd", h.istasyon_id AS "hedefIstasyonId", t.no AS "teslimNo", t.id::int AS "teslimId", t.surum AS "teslimSurum", ${zamanMetni('t.gonderim')} AS gonderim,
            (SELECT ${zamanMetni('max(x.kapanis)')} FROM stok_teslim x WHERE x.uretim_emri_id = r.uretim_emri_id AND x.parti_id = p.id AND x.durum = 'teslim' AND x.kaynak_kimligi LIKE 'hatali:%') AS alinma
       FROM stok_refakat_partisi r LEFT JOIN stok_parti p ON p.refakat_partisi_id = r.id LEFT JOIN stok_bakiye b ON b.parti_id = p.id AND b.miktar > 0
       LEFT JOIN stok_konum k ON k.id = b.konum_id
       LEFT JOIN stok_teslim t ON t.durum = 'yolda' AND t.uretim_emri_id = r.uretim_emri_id AND t.parti_id = p.id AND t.kaynak_konum_id = b.konum_id AND t.statu_id IS NOT DISTINCT FROM b.statu_id
       LEFT JOIN stok_konum h ON h.id = t.hedef_konum_id
      WHERE r.hatali_kaydi_id = ANY($1::int[]) AND r.durum = 'acik' ORDER BY r.hatali_kaydi_id, b.id`, [[...kayitIdler]]);
// Reddedilmiş ve kendi lotunda duran payı bu konumda olan kayıtlar.
export const konumdakiRedKayitlar = async (db: Db, konumId: number): Promise<number[]> => (await db.sorgu<{ id: number }>(
  `SELECT DISTINCT r.hatali_kaydi_id::int AS id FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id
    WHERE b.konum_id = $1 AND p.malzeme_id = r.malzeme_id AND b.miktar > 0 AND b.kalite_durumu = 'red' AND r.kalite_karari = 'red' AND r.hatali_kaydi_id IS NOT NULL ORDER BY 1`, [konumId])).map((x) => x.id);
// Lotun, kararından sonra yola çıkmış ve alınmamış teslimleri (kararTeslimKimligi).
export const kararYoldakiTeslimler = (db: Db, kayitId: number, lotId: number): Promise<TeslimHam[]> =>
  db.sorgu(`${TESLIM_SECIMI} WHERE t.durum = 'yolda' AND starts_with(t.kaynak_kimligi, 'karar:' || $1::int || ':')
       AND (t.uretim_emri_id, t.parti_id) IN (SELECT r.uretim_emri_id, p.id FROM stok_refakat_partisi r JOIN stok_parti p ON p.refakat_partisi_id = r.id WHERE r.id = $2) ORDER BY t.id`, [kayitId, lotId]);
export const reworkLotuBul = async (db: Db, kayitId: number): Promise<number | null> =>
  (await db.tek<{ id: number }>(`SELECT s.alt_refakat_partisi_id AS id FROM stok_refakat_partisi r JOIN stok_uretim_lotu_soyu s ON s.ust_refakat_partisi_id = r.id AND s.tur = 'rework'
      WHERE r.hatali_kaydi_id = $1 ORDER BY s.id LIMIT 1`, [kayitId]))?.id ?? null;
// Kararlı kaydın parçası: kararın açtığı son teslim ile parçayı taşıyan lotun (reworkte -W, redde -H) durduğu yer. Kabulde -H boştur, yer yoktur.
// 5678: lotun (r) kırmızısından parça bırakıldı: uygunsuzluk serbest ya da şartlı bıraktı. Sonradan yeniden kırmızı olsa da hatalı kaydın reddi değildir.
// Parçaya takılan malzemenin sökülüp bırakılması kaydın reddini bozmaz (5713).
export const REDDI_BOZULDU = `EXISTS (SELECT 1 FROM stok_hareketi q JOIN stok_parti qp ON qp.id = q.parti_id WHERE qp.refakat_partisi_id = r.id AND qp.malzeme_id = r.malzeme_id
              AND q.kaynak_kalite_durumu = 'red' AND q.hedef_konum_id IS NOT NULL AND q.hedef_kalite_durumu IS DISTINCT FROM 'red')`;
export interface KararSonrasiYer {
  kayitId: number; konumAd: string | null; istasyonId: number | null; teslimNo: string | null; teslimId: number | null; reddiBozuldu: boolean; teslimDurumu: string | null; hedefAd: string | null; hedefIstasyonId: number | null; kaynakAd: string | null; kaynakIstasyonId: number | null;
}
export const kararSonrasiYerler = (db: Db, kayitIdler: readonly number[]): Promise<KararSonrasiYer[]> =>
  db.sorgu(
    `SELECT r.hatali_kaydi_id::int AS "kayitId", COALESCE(k.ad, k.kod) AS "konumAd", k.istasyon_id AS "istasyonId", t.no AS "teslimNo", t.id AS "teslimId", ${REDDI_BOZULDU} AS "reddiBozuldu", t.durum AS "teslimDurumu",
            COALESCE(h.ad, h.kod) AS "hedefAd", h.istasyon_id AS "hedefIstasyonId", COALESCE(o.ad, o.kod) AS "kaynakAd", o.istasyon_id AS "kaynakIstasyonId"
       FROM stok_refakat_partisi r
       LEFT JOIN LATERAL (SELECT w.id, w.uretim_emri_id FROM stok_uretim_lotu_soyu s JOIN stok_refakat_partisi w ON w.id = s.alt_refakat_partisi_id
          WHERE s.ust_refakat_partisi_id = r.id AND s.tur = 'rework' ORDER BY s.id LIMIT 1) w ON true
       LEFT JOIN LATERAL (SELECT b.konum_id FROM stok_parti p JOIN stok_bakiye b ON b.parti_id = p.id AND b.miktar > 0
          WHERE p.refakat_partisi_id = COALESCE(w.id, r.id) ORDER BY p.malzeme_id = r.malzeme_id DESC, b.id LIMIT 1) y ON true
       LEFT JOIN stok_konum k ON k.id = y.konum_id
       LEFT JOIN LATERAL (SELECT x.id, x.no, x.durum, x.hedef_konum_id, x.kaynak_konum_id FROM stok_teslim x
          WHERE x.uretim_emri_id IN (r.uretim_emri_id, w.uretim_emri_id) AND x.durum IN ('yolda', 'teslim') AND starts_with(x.kaynak_kimligi, 'karar:' || r.hatali_kaydi_id || ':') ORDER BY x.id DESC LIMIT 1) t ON true
       LEFT JOIN stok_konum h ON h.id = t.hedef_konum_id LEFT JOIN stok_konum o ON o.id = t.kaynak_konum_id
      WHERE r.hatali_kaydi_id = ANY($1::int[]) AND r.kalite_karari IS NOT NULL`, [[...kayitIdler]]);
export const hurdaAlani = async (db: Db): Promise<string | null> =>
  (await db.tek<{ ad: string }>("SELECT COALESCE(ad, kod) AS ad FROM stok_konum WHERE aktif AND tur = 'hurda' ORDER BY kod, id LIMIT 1"))?.ad ?? null;
export const karantinaAlanlari = (db: Db): Promise<{ id: number; ad: string }[]> =>
  db.sorgu("SELECT id, COALESCE(ad, kod) AS ad FROM stok_konum WHERE aktif AND tur = 'karantina' ORDER BY kod, id");
export const sonKarantinaAlani = async (db: Db, kisiId: number, alanlar: readonly number[], aciklama: string): Promise<number | null> =>
  alanlar.length === 0 ? null : (await db.tek<{ id: number }>(
    `SELECT hedef_konum_id AS id FROM stok_hareketi WHERE hedef_konum_id = ANY($2::int[]) AND kisi_id = $1 AND tur = 'transfer' AND starts_with(aciklama, $3) ORDER BY id DESC LIMIT 1`,
    [kisiId, [...alanlar], aciklama]))?.id ?? null;
export const karantinaLotuBul = async (db: Db, hataliKaydiId: number): Promise<number | null> =>
  (await db.tek<{ id: number }>('SELECT id FROM stok_refakat_partisi WHERE hatali_kaydi_id = $1', [hataliKaydiId]))?.id ?? null;
// Bağsız (D5c'de doğmuş) kararsız -K'ler: karantina soyunun üst lotu verilen emirlerden birinin. Hatalı kaydının zamanı verilirse yalnız
// onunla aynı işlemde doğabilecek olan: -K işlem başı saatini (now), hatalı kaydı işlem içi saati (clock_timestamp) taşır.
export const bagsizKarantinaLotlari = async (db: Db, emirler: readonly number[], adet: number, zaman: string | null): Promise<number[]> =>
  (await db.sorgu<{ id: number }>(
    `SELECT DISTINCT r.id FROM stok_refakat_partisi r
       JOIN stok_uretim_lotu_soyu s ON s.alt_refakat_partisi_id = r.id AND s.tur = 'karantina'
       JOIN stok_refakat_partisi u ON u.id = s.ust_refakat_partisi_id
      WHERE r.hatali_kaydi_id IS NULL AND r.kalite_karari IS NULL AND r.durum = 'acik' AND u.uretim_emri_id = ANY($1::int[])
        AND r.adet = $2
        AND ($3::timestamptz IS NULL OR r.kayit_zamani BETWEEN $3::timestamptz - interval '30 seconds' AND $3::timestamptz)
      ORDER BY r.id`, [emirler, adet, zaman])).map((x) => x.id);
// 4637 D6: -K'de iz (alt lot, partisinden çıkan stok, birleşme) varsa; kalitenin parçayı alması partiyi değiştirmez, iz değildir. Sayım farkını
// karar kapatır (payiTamamla), o da iz değildir.
// İz varsa hatalı kaydı iptal edilemez (kaliteden düzeltilir).
export const karantinaIzVar = async (db: Db, lotId: number): Promise<boolean> =>
  (await db.tek<{ var: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM stok_uretim_lotu_soyu WHERE ust_refakat_partisi_id = $1)
         OR EXISTS (SELECT 1 FROM stok_parti p JOIN stok_hareketi h ON h.parti_id = p.id WHERE p.refakat_partisi_id = $1
                     AND ((h.tur = 'cikis' AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)) OR h.hedef_parti_id <> h.parti_id))
         OR EXISTS (SELECT 1 FROM stok_refakat_partisi WHERE id = $1 AND birlestigi_refakat_partisi_id IS NOT NULL) AS var`, [lotId]))!.var;
// Karar bir kez yazılır: kararlı satırda yazmaz (çağıran 409 döner).
export const kaliteKarariYaz = async (db: Db, lotId: number, karar: KaliteKarariLotu): Promise<boolean> =>
  (await db.tek<{ id: number }>(
    'UPDATE stok_refakat_partisi SET kalite_karari = $2, kalite_karari_zamani = now() WHERE id = $1 AND kalite_karari IS NULL RETURNING id', [lotId, karar])) !== null;

// Lotun partileri (malzeme başına bir; T2) ve artı bakiyeli olanlar.
export const lotunStokluPartileri = (db: Db, lotId: number): Promise<{ partiId: number; malzemeId: number }[]> =>
  db.sorgu(`SELECT p.id::int AS "partiId", p.malzeme_id AS "malzemeId" FROM stok_parti p
             WHERE p.refakat_partisi_id = $1 AND EXISTS (SELECT 1 FROM stok_bakiye b WHERE b.parti_id = p.id AND b.miktar > 0) ORDER BY p.id`, [lotId]);

// ---- D5c: hatalı parçanın lotu --------------------------------------------------------------------------------------------------
// Emrin (ya da üst emrin) bu konumda stoğu olan açık numaralı lotları; hatalı parçanın lotu çalışılacak lot değildir. Kartsız hatalıda aday lot. konumId null: her yerde.
export const konumdakiEmirLotlari = async (db: Db, emirler: number[], konumId: number | null): Promise<number[]> =>
  (await db.sorgu<{ id: number }>(
    `SELECT r.id FROM stok_refakat_partisi r
      WHERE r.uretim_emri_id = ANY($1::int[]) AND r.lot_no IS NOT NULL AND r.durum = 'acik' AND r.hatali_kaydi_id IS NULL
        AND EXISTS (SELECT 1 FROM stok_parti p JOIN stok_bakiye b ON b.parti_id = p.id
                     WHERE p.refakat_partisi_id = r.id AND ($2::int IS NULL OR b.konum_id = $2) AND b.miktar > 0)
      ORDER BY r.id`, [emirler, konumId])).map((r) => r.id);
// Emirlerin kendi üretim lotlarında bu hâlde duran, her yerde; toplam her kalitede, hatalı lotu (-H) da içinde.
export const emirlerinLotundaDuran = (db: Db, malzemeId: number, statuId: number, emirler: readonly number[]): Promise<{ uretimEmriId: number; serbest: string; toplam: string }[]> =>
  db.sorgu(`SELECT r.uretim_emri_id::int AS "uretimEmriId", COALESCE(sum(b.miktar) FILTER (WHERE b.kalite_durumu = 'serbest'), 0)::text AS serbest, sum(b.miktar)::text AS toplam
              FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id
             WHERE b.malzeme_id = $1 AND b.statu_id = $2 AND b.miktar > 0 AND r.lot_no IS NOT NULL AND r.uretim_emri_id = ANY($3::int[]) GROUP BY 1`, [malzemeId, statuId, emirler]);
// konumdakiEmirLotlari'nın her yerdeki biçimi.
export const emirlerinDoluLotlari = async (db: Db, emirler: number[]): Promise<number[]> =>
  (await db.sorgu<{ id: number }>(
    `SELECT r.id FROM stok_refakat_partisi r
      WHERE r.uretim_emri_id = ANY($1::int[]) AND r.lot_no IS NOT NULL AND r.durum = 'acik' AND r.hatali_kaydi_id IS NULL
        AND EXISTS (SELECT 1 FROM stok_parti p JOIN stok_bakiye b ON b.parti_id = p.id WHERE p.refakat_partisi_id = r.id AND b.miktar > 0)
      ORDER BY r.id`, [emirler])).map((r) => r.id);
// Lotun bu konumda duran bütün parçası, kalitesi ne olursa olsun.
export const konumdakiLotMiktarlari = (db: Db, lotlar: number[], konumId: number): Promise<{ id: number; miktar: string }[]> =>
  db.sorgu(`SELECT p.refakat_partisi_id::int AS id, sum(b.miktar)::text AS miktar FROM stok_parti p JOIN stok_bakiye b ON b.parti_id = p.id
             WHERE p.refakat_partisi_id = ANY($1::bigint[]) AND b.konum_id = $2 AND b.miktar > 0 GROUP BY 1`, [lotlar, konumId]);

// ---- D6: elle birleştirme ------------------------------------------------------------------------------------------------------
// Kilitsiz okuma: çağıran kökleri ve lotları önceden kilitler (kök artan, lot artan). toplamaId kökün doğduğu hazırlık listesi.
export interface BirlesmeLotuHam {
  id: number; lotNo: string; uretimEmriId: number; malzemeId: number; kaynakPartiId: number | null; rotaRevizyonuId: number | null; mamulRevizyonu: string | null;
  atlananAdimlar: number[]; durum: 'acik' | 'iptal'; birlesti: boolean; kaliteKarari: string | null; adet: number | null; kokId: number; toplamaId: number | null;
}
export const birlesmeLotlari = (db: Db, idler: readonly number[]): Promise<BirlesmeLotuHam[]> =>
  db.sorgu(`SELECT r.id, r.lot_no AS "lotNo", r.uretim_emri_id AS "uretimEmriId", r.malzeme_id AS "malzemeId", r.parti_id AS "kaynakPartiId",
      r.rota_revizyonu_id AS "rotaRevizyonuId", r.mamul_revizyonu AS "mamulRevizyonu", r.atlanan_adimlar AS "atlananAdimlar", r.durum,
      r.birlestigi_refakat_partisi_id IS NOT NULL AS birlesti, r.kalite_karari AS "kaliteKarari", r.adet, k.id AS "kokId", a.toplama_id::int AS "toplamaId"
    FROM stok_refakat_partisi r JOIN stok_refakat_partisi k ON k.id = COALESCE(r.kok_refakat_partisi_id, r.id)
    LEFT JOIN stok_toplama_adimi a ON a.id = k.toplama_adimi_id
   WHERE r.id = ANY($1::int[]) AND r.lot_no IS NOT NULL ORDER BY r.id`, [idler]);
// Lotun bütün partileri (malzeme başına bir; T2), stoklu olsun olmasın.
export const lotPartileri = (db: Db, lotId: number): Promise<{ partiId: number; malzemeId: number }[]> =>
  db.sorgu('SELECT p.id::int AS "partiId", p.malzeme_id AS "malzemeId" FROM stok_parti p WHERE p.refakat_partisi_id = $1 ORDER BY p.id', [lotId]);
// Bu işlemde (sayım geri alınınca ya da kararda) bu partilere dönen girdi: yer ve kalite başına net.
export const islemdeDonenler = async (db: Db, partiler: readonly number[]): Promise<{ malzemeId: number; partiId: number; konumId: number; statuId: number | null; kalite: KaliteDurumu; miktar: string }[]> =>
  partiler.length === 0 ? [] : db.sorgu(`WITH h AS (SELECT * FROM stok_hareketi WHERE zaman = now() AND (parti_id = ANY($1::bigint[]) OR hedef_parti_id = ANY($1::bigint[])))
    SELECT malzeme_id AS "malzemeId", parti::int AS "partiId", konum AS "konumId", statu AS "statuId", kalite, sum(m)::text AS miktar FROM (
      SELECT malzeme_id, COALESCE(hedef_parti_id, parti_id) AS parti, hedef_konum_id AS konum, hedef_statu_id AS statu, hedef_kalite_durumu AS kalite, miktar AS m FROM h WHERE hedef_konum_id IS NOT NULL
      UNION ALL SELECT malzeme_id, parti_id, kaynak_konum_id, kaynak_statu_id, kaynak_kalite_durumu, -miktar FROM h WHERE kaynak_konum_id IS NOT NULL
    ) y WHERE parti = ANY($1::bigint[]) GROUP BY 1, 2, 3, 4, 5 HAVING sum(m) > 0`, [[...partiler]]);
// Lotun soyu (Stok Merkezi > Üretim lotları alt kısmı): üst ve alt lotlar.
export interface LotSoyuHam { yon: 'ust' | 'alt'; lotId: number; lotNo: string | null; tur: 'bolme' | 'birlesme' | 'karantina' | 'hurda' | 'rework' | 'tuketim' | 'devir'; miktar: string; kisiId: number | null; zaman: string }
// Tüketim (D7b) bağ başına net toplamdır: geri alma eksi satırla kapanır, sıfıra inen bağ görünmez.
export const lotSoyu = (db: Db, lotId: number): Promise<LotSoyuHam[]> =>
  db.sorgu(`WITH s AS (
      SELECT CASE WHEN alt_refakat_partisi_id = $1 THEN 'ust' ELSE 'alt' END AS yon,
             CASE WHEN alt_refakat_partisi_id = $1 THEN ust_refakat_partisi_id ELSE alt_refakat_partisi_id END AS diger, tur, miktar, kisi_id, zaman, id
        FROM stok_uretim_lotu_soyu WHERE alt_refakat_partisi_id = $1 OR ust_refakat_partisi_id = $1),
    t AS (
      SELECT yon, diger, tur, miktar, kisi_id, zaman, id FROM s WHERE tur <> 'tuketim'
      UNION ALL
      SELECT yon, diger, 'tuketim', sum(miktar), (array_agg(kisi_id ORDER BY id DESC))[1], max(zaman), max(id) FROM s WHERE tur = 'tuketim'
       GROUP BY yon, diger HAVING sum(miktar) > 0)
    SELECT t.yon, r.id AS "lotId", r.lot_no AS "lotNo", t.tur, t.miktar::text, t.kisi_id AS "kisiId", ${zamanMetni('t.zaman')} AS zaman
      FROM t JOIN stok_refakat_partisi r ON r.id = t.diger
     ORDER BY t.zaman, t.id`, [lotId]);

// ---- D7a: lotun son biten adımı için soy zinciri ---------------------------------------------------------------------------------
// 5594: kapanmış işin işlenmemiş ham maddesi başka işe verildi. Eski lot sürer, yeni lot onun ne adımını ne sayılmış parçasını devralır.
const HAM_DEVRI = `(s.tur = 'devir' AND NOT EXISTS (SELECT 1 FROM stok_refakat_partisi u WHERE u.id = s.ust_refakat_partisi_id AND u.birlestigi_refakat_partisi_id = s.alt_refakat_partisi_id))`;
// Lotların üst lotları ve kendi emirleri; zincir çağıranda kurulur. Tüketim soyu (alt parça montajda) ilerleme taşımaz.
export const lotUstleri = (db: Db, idler: readonly number[]): Promise<{ alt: number; ust: number }[]> =>
  db.sorgu(`SELECT s.alt_refakat_partisi_id AS alt, s.ust_refakat_partisi_id AS ust FROM stok_uretim_lotu_soyu s
     WHERE s.alt_refakat_partisi_id = ANY($1::int[]) AND s.tur <> 'tuketim' AND NOT ${HAM_DEVRI} ORDER BY s.id`, [idler]);
// Eksi sayımın lot sınırı: verilen kartların bölme, birleşme ve devir soyu (iki yönde), doğuş sırasıyla. Bölünen parçanın statüsü ve kalitesi
// bölme hareketindedir. Seçilen lot numarasızsa ya da yoksa boş döner; soyu olmayan numaralı lotta tek satır, bağı null.
export interface SayimLotuBagiHam {
  id: string | null; ust: number; alt: number; tur: 'bolme' | 'birlesme' | 'devir'; adet: number | null;
  altMalzemeId: number; malzemeId: number | null; statuId: number | null; kaliteDurumu: string | null;
  kararKaydiId: number | null; // kararın böldüğü parçanın hatalı kaydı
}
export const sayimLotuSoyu = (db: Db, lotId: number, kartlar: readonly number[]): Promise<SayimLotuBagiHam[]> =>
  db.sorgu<SayimLotuBagiHam>(`WITH RECURSIVE k(id) AS (
       SELECT unnest($2::int[])
       UNION SELECT CASE WHEN s.ust_refakat_partisi_id = k.id THEN s.alt_refakat_partisi_id ELSE s.ust_refakat_partisi_id END
         FROM k JOIN stok_uretim_lotu_soyu s ON (s.ust_refakat_partisi_id = k.id OR s.alt_refakat_partisi_id = k.id) AND s.tur IN ('bolme', 'birlesme', 'devir') AND NOT ${HAM_DEVRI})
     SELECT b.id::text AS id, b.ust, b.alt, b.tur, b.adet, b."altMalzemeId", b."malzemeId", b."statuId", b."kaliteDurumu", b."kararKaydiId"
       FROM stok_refakat_partisi l
       LEFT JOIN (
         SELECT s.id, s.ust_refakat_partisi_id AS ust, s.alt_refakat_partisi_id AS alt, s.tur, r.adet, r.malzeme_id AS "altMalzemeId",
                h.malzeme_id AS "malzemeId", h.kaynak_statu_id AS "statuId", h.kaynak_kalite_durumu AS "kaliteDurumu",
                kt.kayit AS "kararKaydiId"
           FROM stok_uretim_lotu_soyu s JOIN stok_refakat_partisi r ON r.id = s.alt_refakat_partisi_id
           -- Kararın bölmesi ve açtığı teslim aynı işlemdedir; lotun sonraki teslimi başka bir kararın olabilir.
           LEFT JOIN LATERAL (
             SELECT split_part(t.kaynak_kimligi, ':', 2)::int AS kayit FROM stok_teslim t JOIN stok_parti tp ON tp.id = t.parti_id
              WHERE s.tur = 'bolme' AND tp.refakat_partisi_id = s.alt_refakat_partisi_id AND t.gonderim = s.zaman AND t.kaynak_kimligi LIKE 'karar:%'
              ORDER BY t.id LIMIT 1) kt ON true
           LEFT JOIN LATERAL (
             SELECT x.malzeme_id, x.kaynak_statu_id, x.kaynak_kalite_durumu FROM stok_parti hp JOIN stok_hareketi x ON x.hedef_parti_id = hp.id
               JOIN stok_parti kp ON kp.id = x.parti_id
              WHERE s.tur = 'bolme' AND x.tur = 'transfer' AND hp.refakat_partisi_id = s.alt_refakat_partisi_id AND kp.refakat_partisi_id = s.ust_refakat_partisi_id
              ORDER BY x.id LIMIT 1) h ON true
          WHERE s.ust_refakat_partisi_id IN (SELECT id FROM k) AND s.tur IN ('bolme', 'birlesme', 'devir') AND NOT ${HAM_DEVRI}) b ON true
      WHERE l.id = $1 AND l.lot_no IS NOT NULL ORDER BY b.id`, [lotId, [...new Set([lotId, ...kartlar])]]);
export const lotEmirleri = (db: Db, idler: readonly number[]): Promise<{ id: number; uretimEmriId: number }[]> =>
  db.sorgu('SELECT id, uretim_emri_id AS "uretimEmriId" FROM stok_refakat_partisi WHERE id = ANY($1::int[])', [idler]);

export const partiUretimLotNolari = async (db: Db, partiIdler: readonly number[]): Promise<Map<number, string>> =>
  new Map((partiIdler.length === 0 ? [] : await db.sorgu<{ id: number; no: string }>(
    `SELECT p.id::int AS id, r.lot_no AS no FROM stok_parti p JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id
      WHERE p.id = ANY($1::int[]) AND r.lot_no IS NOT NULL`, [[...partiIdler]])).map((r) => [r.id, r.no]));

// ---- D7b: montajda tüketim soyu (KURGU 19, Risk D7b koşul 1-3) -------------------------------------------------------------------
// Partilerin numaralı üretim lotu (refakat partisi lot numaralı ve açık değilse de: sarf olmuş parça lotun kendisinden çıkar).
export const partiLotlari = async (db: Db, partiIdler: readonly number[]): Promise<Map<number, number>> =>
  new Map((partiIdler.length === 0 ? [] : await db.sorgu<{ partiId: number; lotId: number }>(
    `SELECT p.id::int AS "partiId", r.id AS "lotId" FROM stok_parti p JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id
      WHERE p.id = ANY($1::bigint[]) AND r.lot_no IS NOT NULL`, [[...new Set(partiIdler)]])).map((r) => [r.partiId, r.lotId]));
export const tuketimSoyuYaz = (db: Db, t: { ustId: number; altId: number; miktar: string; kisiId: number; hareketId: number }): Promise<unknown> =>
  db.sorgu(`INSERT INTO stok_uretim_lotu_soyu (ust_refakat_partisi_id, alt_refakat_partisi_id, tur, miktar, kisi_id, hareket_id)
     VALUES ($1, $2, 'tuketim', $3, $4, $5)`, [t.ustId, t.altId, t.miktar, t.kisiId, t.hareketId]);
// 4706: lotun malzemesinin en son işlendiği lot (geri alınan bağ sayılmaz).
export const tuketenLot = async (db: Db, lotId: number): Promise<number | null> =>
  (await db.tek<{ id: number }>(
    `SELECT alt_refakat_partisi_id AS id FROM stok_uretim_lotu_soyu WHERE ust_refakat_partisi_id = $1 AND tur = 'tuketim'
      GROUP BY alt_refakat_partisi_id HAVING sum(miktar) > 0 ORDER BY max(id) DESC LIMIT 1`, [lotId]))?.id ?? null;
// Lotun malzemesini en son harcayan iş emri (elle yazılan sarfta null); hiç harcanmadıysa satır yok.
export const lotunSonSarfi = (db: Db, lotId: number): Promise<{ isEmriId: number | null } | null> =>
  db.tek(`SELECT h.is_emri_id::int AS "isEmriId" FROM stok_parti p JOIN stok_hareketi h ON h.parti_id = p.id
           WHERE p.refakat_partisi_id = $1 AND h.tur = 'cikis' AND h.cikis_nedeni = 'uretime_sarf'
             AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id) ORDER BY h.id DESC LIMIT 1`, [lotId]);
// Geri alınan sarfın olumlu tüketim satırı aynı miktarla eksiye yazılır (miktar yeniden hesaplanmaz); satır yoksa yazılmaz.
export const tuketimSoyuGeriAl = (db: Db, g: { sarfId: number; geriAlmaId: number; kisiId: number }): Promise<{ ustId: number; altId: number } | null> =>
  db.tek(`INSERT INTO stok_uretim_lotu_soyu (ust_refakat_partisi_id, alt_refakat_partisi_id, tur, miktar, kisi_id, hareket_id)
     SELECT ust_refakat_partisi_id, alt_refakat_partisi_id, 'tuketim', -miktar, $3, $2 FROM stok_uretim_lotu_soyu
      WHERE hareket_id = $1 AND tur = 'tuketim' AND miktar > 0
     RETURNING ust_refakat_partisi_id AS "ustId", alt_refakat_partisi_id AS "altId"`, [g.sarfId, g.geriAlmaId, g.kisiId]);

// 4620 D8: istasyonda stoğu olan açık, birleşmemiş numaralı lotlar (Etiketler penceresi). Lot işlendikçe başka malzemeye döner;
// miktar lotun bu istasyondaki en son açılan malzeme partisinin bakiyesidir (parçanın şimdiki hali).
export interface IstasyonLotKarti { id: number; lotNo: string; miktar: string; zaman: string; kisiId: number }
export const istasyonLotKartlari = (db: Db, konumId: number, emirler: readonly number[], sinir: number): Promise<IstasyonLotKarti[]> =>
  emirler.length === 0 ? Promise.resolve([]) : db.sorgu(
    `SELECT r.id::int AS id, r.lot_no AS "lotNo", x.miktar, ${zamanMetni('r.kayit_zamani')} AS zaman, r.acan_kisi_id AS "kisiId"
       FROM stok_refakat_partisi r
       JOIN LATERAL (SELECT sum(b.miktar)::text AS miktar FROM stok_parti p JOIN stok_bakiye b ON b.parti_id = p.id AND b.konum_id = $1
                      WHERE p.refakat_partisi_id = r.id AND p.malzeme_id = (
                        SELECT p2.malzeme_id FROM stok_parti p2 JOIN stok_bakiye b2 ON b2.parti_id = p2.id AND b2.konum_id = $1 AND b2.miktar > 0
                         WHERE p2.refakat_partisi_id = r.id ORDER BY p2.id DESC LIMIT 1)) x ON x.miktar IS NOT NULL
      WHERE r.uretim_emri_id = ANY($2::int[]) AND r.lot_no IS NOT NULL AND r.durum = 'acik' AND r.hatali_kaydi_id IS NULL AND r.birlestigi_refakat_partisi_id IS NULL
      ORDER BY r.id DESC LIMIT $3`, [konumId, emirler, sinir]);
// 4620 D8: hatalı kaydı başına -K lotu ve kararla doğan alt lot (-W/-H); tek sorgu (Kalite Merkezi listesi).
export const hataliKayitLotlari = (db: Db, kayitIdler: readonly number[]): Promise<{ kayitId: number; karantina: string; dogan: string | null; kaynak: string | null }[]> =>
  kayitIdler.length === 0 ? Promise.resolve([]) : db.sorgu(
    `SELECT k.hatali_kaydi_id::int AS "kayitId", k.lot_no AS karantina,
            (SELECT a.lot_no FROM stok_uretim_lotu_soyu s JOIN stok_refakat_partisi a ON a.id = s.alt_refakat_partisi_id
              WHERE s.ust_refakat_partisi_id = k.id AND s.tur IN ('hurda', 'rework') ORDER BY s.id LIMIT 1) AS dogan,
            (SELECT u.lot_no FROM stok_uretim_lotu_soyu s JOIN stok_refakat_partisi u ON u.id = s.ust_refakat_partisi_id
              WHERE s.alt_refakat_partisi_id = k.id AND s.tur = 'karantina' ORDER BY s.id LIMIT 1) AS kaynak
       FROM stok_refakat_partisi k WHERE k.hatali_kaydi_id = ANY($1::int[]) AND k.lot_no IS NOT NULL`, [kayitIdler]);
// 4694: hatalı parçanın ayrıldığı lotun bugünkü numarası (numara değişimleri izlenir, elle birleşen lotta durur): kalan sağlamlar oradadır.
export const hataliSaglamLotu = (db: Db, kayitId: number): Promise<{ id: number; lotNo: string } | null> =>
  db.tek(`WITH RECURSIVE y(id, derinlik) AS (
       SELECT s.ust_refakat_partisi_id, 0 FROM stok_refakat_partisi k JOIN stok_uretim_lotu_soyu s ON s.alt_refakat_partisi_id = k.id AND s.tur = 'karantina'
        WHERE k.hatali_kaydi_id = $1
       UNION ALL SELECT s.alt_refakat_partisi_id, y.derinlik + 1 FROM y JOIN stok_uretim_lotu_soyu s ON s.ust_refakat_partisi_id = y.id AND s.tur = 'birlesme'
        WHERE y.derinlik < 1000 AND NOT EXISTS (SELECT 1 FROM stok_uretim_lotu_soyu b WHERE b.alt_refakat_partisi_id = s.alt_refakat_partisi_id AND b.tur = 'birlesme' AND b.id <> s.id))
     SELECT r.id, r.lot_no AS "lotNo" FROM y JOIN stok_refakat_partisi r ON r.id = y.id WHERE r.lot_no IS NOT NULL ORDER BY y.derinlik DESC, r.id DESC LIMIT 1`, [kayitId]);


// ---- D7d3: sahipsiz lotu yeni emre bağlama ----------------------------------------------------------------------------------------
// Aday lotlar: numaralı, açık, birleşmemiş ve lotun bir partisinde artı bakiye var (emrin durumu çağıranda, uretim-emirleri disari'dan).
export const sahipsizAdayLotlar = (db: Db, sinir: number): Promise<{ id: number }[]> =>
  db.sorgu(`SELECT r.id FROM stok_refakat_partisi r
     WHERE r.lot_no IS NOT NULL AND r.durum = 'acik' AND r.hatali_kaydi_id IS NULL AND r.birlestigi_refakat_partisi_id IS NULL
       AND EXISTS (SELECT 1 FROM stok_parti p JOIN stok_bakiye b ON b.parti_id = p.id WHERE p.refakat_partisi_id = r.id AND b.miktar > 0)
     ORDER BY r.id LIMIT $1`, [sinir]);
// Emrin lotlarla karşılanan adedi: kök lotlar (hazırlıkta doğan) ve devirle gelenler; iptal olanlar sayılmaz. Bölme ve birleşme kökün
// adedini taşır, ayrıca sayılmaz.
export const emrinLotAdedi = async (db: Db, uretimEmriId: number): Promise<number> =>
  (await db.tek<{ n: number }>(`SELECT COALESCE(sum(r.adet), 0)::int AS n FROM stok_refakat_partisi r
     WHERE r.uretim_emri_id = $1 AND r.lot_no IS NOT NULL AND r.durum <> 'iptal'
       AND (r.kok_refakat_partisi_id IS NULL OR EXISTS (SELECT 1 FROM stok_uretim_lotu_soyu s WHERE s.alt_refakat_partisi_id = r.id AND s.tur = 'devir'))`,
  [uretimEmriId]))!.n;

// 5512: açık işlerin ve stok satırlarının ne kadarı lota bağlı. eskiAkista: stok hareketi olup lot akışına girmemiş iş.
export interface IslerinLotSayilari { toplam: number; lotAkisinda: number; eskiAkista: number; bolunmus: number; bolunmusLotlu: number }
export const islerinLotSayilari = async (db: Db, isler: readonly { id: number; ustEmirId: number | null }[]): Promise<IslerinLotSayilari> => (await db.tek<IslerinLotSayilari>(
  `SELECT count(*)::int AS toplam, (count(*) FILTER (WHERE x.lotlu))::int AS "lotAkisinda", (count(*) FILTER (WHERE x.hareketli AND NOT x.lotlu))::int AS "eskiAkista",
          (count(*) FILTER (WHERE x.bolunmus))::int AS bolunmus, (count(*) FILTER (WHERE x.bolunmus AND x.lotlu))::int AS "bolunmusLotlu"
     FROM (SELECT i.bolunmus, EXISTS (SELECT 1 FROM stok_uretim_lotu_emri l WHERE l.uretim_emri_id = i.id) AS lotlu,
                  EXISTS (SELECT 1 FROM stok_hareketi h WHERE h.uretim_emri_id = i.id) AS hareketli
             FROM unnest($1::int[], $2::boolean[]) AS i (id, bolunmus)) x`, [isler.map((i) => i.id), isler.map((i) => i.ustEmirId !== null)]))!;
export interface StoktakiLotSayilari {
  zaman: string; toplam: number; uretimLotlu: number; eskiKartli: number; iseBagli: number; alisLotlu: number; lotsuz: number;
  istasyonEksi: number; istasyonEksiLotsuz: number; kabul: number; kabulLotsuz: number;
}
export const stoktakiLotSayilari = async (db: Db, kabulGunu: number): Promise<StoktakiLotSayilari> => (await db.tek<StoktakiLotSayilari>(
  `SELECT ${zamanMetni('now()')} AS zaman, s.*, g.*
     FROM (SELECT count(*)::int AS toplam, (count(*) FILTER (WHERE r.lot_no IS NOT NULL))::int AS "uretimLotlu",
                  (count(*) FILTER (WHERE r.id IS NOT NULL AND r.lot_no IS NULL))::int AS "eskiKartli",
                  (count(*) FILTER (WHERE p.refakat_partisi_id IS NULL AND p.uretim_emri_id IS NOT NULL))::int AS "iseBagli",
                  (count(*) FILTER (WHERE b.parti_id IS NOT NULL AND p.refakat_partisi_id IS NULL AND p.uretim_emri_id IS NULL))::int AS "alisLotlu",
                  (count(*) FILTER (WHERE b.parti_id IS NULL))::int AS lotsuz, (count(*) FILTER (WHERE b.miktar < 0))::int AS "istasyonEksi",
                  (count(*) FILTER (WHERE b.miktar < 0 AND b.parti_id IS NULL))::int AS "istasyonEksiLotsuz"
             FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id LEFT JOIN stok_parti p ON p.id = b.parti_id
                  LEFT JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id WHERE k.tur = 'istasyon') s
     CROSS JOIN (SELECT count(*)::int AS kabul, (count(*) FILTER (WHERE COALESCE(h.hedef_parti_id, h.parti_id) IS NULL))::int AS "kabulLotsuz"
             FROM stok_hareketi h WHERE h.tur = 'giris' AND h.giris_kaynagi = 'mal_kabul' AND h.zaman > now() - make_interval(days => $1)) g`, [kabulGunu]))!;
