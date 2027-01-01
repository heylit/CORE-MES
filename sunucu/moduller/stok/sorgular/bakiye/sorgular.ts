import type { Db } from '#cekirdek/db.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import type { Dilim, SiralamaIstegi } from '#cekirdek/liste.ts';
import { siralamaSql } from '#cekirdek/liste.ts';
import type { SiralamaTanimi } from '#cekirdek/liste.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import { aramaSade } from '#paylasilan/kayit-aramasi.ts';
import type { DevreyeFisiTuru, KaliteDurumu, KonumTuru, YapilanIs } from '#paylasilan/sozlesme/stok.ts';
import { EKSI_KAPANDI, hareketFisiTuru } from '../../kurallar.ts';
import { KARARINI_BEKLER, KUSURLU_GECIS } from '../../red-paylari-kurallar.ts';
import { HAREKET_BAGLARI, HAREKET_SECIMI, HATALI_PAYI_DEGIL_SQL, S, TAKIM_YERI_SQL, YAPILAN_IS_SQL, icinde, malzemeFisineBagla } from '../ortak/sorgular.ts';
import { hareketOncesiPay, hareketSonrasiPay } from '../../servis/pay.ts';
import type { BakiyeHam, HareketHam, PartiHam } from '../depo/sorgular.ts';

// ---- Bakiye ------------------------------------------------------------------------------------------------------------
const BAKIYE_SECIMI = `SELECT b.id, b.malzeme_id AS "malzemeId", b.konum_id AS "konumId", k.kod AS "konumKod", k.tur AS "konumTur", b.parti_id AS "partiId",
  p.lot_no AS "lotNo", p.tedarikci_parti_no AS "tedarikciPartiNo", p.dokum_no AS "dokumNo", p.uretim_emri_id AS "uretimEmriId", b.miktar,
  ${zamanMetni('b.ilk_giris')} AS "ilkGiris", b.ambalaj_tur AS "ambalajTur", b.ambalaj_olcu AS "ambalajOlcu", b.ambalaj_adet AS "ambalajAdet", b.statu_id AS "statuId",
  b.kalite_durumu AS "kaliteDurumu", sk.son_kullanma AS "sonKullanma", ${zamanMetni('b.konuma_gelis')} AS "konumaGelis", ps.sahip_firma_id AS "sahipFirmaId"
  FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id LEFT JOIN stok_parti p ON p.id = b.parti_id
  LEFT JOIN stok_parti_son_kullanma sk ON sk.parti_id = b.parti_id LEFT JOIN stok_parti_sahibi ps ON ps.parti_id = b.parti_id`;
// Statü verilmezse serbest (statüsüz) satır: düşüm, sayım ve taşıma yalnız serbest stoğa dokunur (STK-S3); statülü stok statü
// değişimiyle serbeste döner. Kalite durumu da aynı kuraldır: verilmezse serbest satır.
const BAKIYE_SATIRI = `${BAKIYE_SECIMI} WHERE b.malzeme_id = $1 AND b.konum_id = $2 AND b.parti_id IS NOT DISTINCT FROM $3 AND b.statu_id IS NOT DISTINCT FROM $4
            AND b.kalite_durumu = $5`;
export const bakiyeKilitle = (db: Db, malzemeId: number, konumId: number, partiId: number | null, statuId: number | null = null, kalite: KaliteDurumu = 'serbest'): Promise<BakiyeHam | null> =>
  db.tek(`${BAKIYE_SATIRI} FOR UPDATE OF b`, [malzemeId, konumId, partiId, statuId, kalite]);
export const bakiyeOku = (db: Db, malzemeId: number, konumId: number, partiId: number | null, statuId: number | null = null, kalite: KaliteDurumu = 'serbest'): Promise<BakiyeHam | null> =>
  db.tek(BAKIYE_SATIRI, [malzemeId, konumId, partiId, statuId, kalite]);
// Statüsüz parçanın bir konumdaki bütün kalite satırları, kilitli (4731): fason konumundaki toplam kaliteye bölünmeden sayılır.
export const kaliteSatirlariniKilitle = (db: Db, malzemeId: number, konumId: number, partiId: number | null): Promise<{ kaliteDurumu: KaliteDurumu; miktar: string }[]> =>
  db.sorgu(`SELECT kalite_durumu AS "kaliteDurumu", miktar::text AS miktar FROM stok_bakiye
             WHERE malzeme_id = $1 AND konum_id = $2 AND parti_id IS NOT DISTINCT FROM $3 AND statu_id IS NULL ORDER BY id FOR UPDATE`, [malzemeId, konumId, partiId]);
// Lot numarası ya da üretim emriyle parti (Kalite Merkezi, 229 a); ikisi verilirse ikisine de uyan. Hiçbiri yoksa boş.
export const partileriBul = async (db: Db, a: { lotNo?: string | undefined; uretimEmriId?: number | undefined }): Promise<number[]> =>
  a.lotNo === undefined && a.uretimEmriId === undefined ? [] : (await db.sorgu<{ id: number }>(
    'SELECT id FROM stok_parti WHERE ($1::text IS NULL OR lot_no = $1) AND ($2::int IS NULL OR uretim_emri_id = $2) ORDER BY id', [a.lotNo ?? null, a.uretimEmriId ?? null])).map((r) => r.id);
// Partinin hedef kalitede olmayan artı bakiye satırları; kilit kaliteDegistir'dedir.
export const partininBakiyeleri = (db: Db, partiId: number, haric: KaliteDurumu): Promise<{ malzemeId: number; konumId: number; statuId: number | null; kaliteDurumu: KaliteDurumu }[]> =>
  db.sorgu(`SELECT malzeme_id AS "malzemeId", konum_id AS "konumId", statu_id AS "statuId", kalite_durumu AS "kaliteDurumu" FROM stok_bakiye
              WHERE parti_id = $1 AND kalite_durumu <> $2 AND miktar > 0 ORDER BY id`, [partiId, haric]);
export const partininKarantinaBakiyeleri = (db: Db, partiId: number): Promise<{ malzemeId: number; konumId: number; statuId: number | null; kaliteDurumu: KaliteDurumu; miktar: string }[]> =>
  db.sorgu(`SELECT b.malzeme_id AS "malzemeId", b.konum_id AS "konumId", b.statu_id AS "statuId", b.kalite_durumu AS "kaliteDurumu", b.miktar::text AS miktar
              FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.parti_id = $1 AND k.tur = 'karantina' AND b.miktar > 0 ORDER BY b.id`, [partiId]);
// Partilerin red bakiyeleri, yoldaki teslime ayrılan düşülmüş (karantinadan bırakmadaki hesap) ve ayrılanın kendisi; önce karantina konumları.
// Ayrılan bakiyeyi aşmışsa (yoldayken eksik sayıldı) kullanılabilir sıfırdır, eksiye inmez.
export const partilerinRedBakiyeleri = (db: Db, partiIdler: readonly number[]): Promise<{ partiId: number; konumId: number; statuId: number | null; kullanilabilir: string; ayrilan: string; karantina: boolean }[]> =>
  db.sorgu(`SELECT b.parti_id AS "partiId", b.konum_id AS "konumId", b.statu_id AS "statuId", k.tur = 'karantina' AS karantina,
              (b.miktar - y.ayrilan)::text AS kullanilabilir, y.ayrilan::text AS ayrilan
              FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id
              CROSS JOIN LATERAL (SELECT LEAST(b.miktar, COALESCE(sum(t.miktar), 0)) AS ayrilan FROM stok_teslim t WHERE t.durum = 'yolda' AND t.kaynak_konum_id = b.konum_id
                AND t.malzeme_id = b.malzeme_id AND t.parti_id = b.parti_id AND t.statu_id IS NOT DISTINCT FROM b.statu_id AND t.kalite_durumu = b.kalite_durumu) y
              WHERE b.parti_id = ANY($1::int[]) AND b.kalite_durumu = 'red' AND b.miktar > 0
              ORDER BY b.parti_id, (k.tur = 'karantina') DESC, b.konum_id, b.statu_id NULLS FIRST`, [partiIdler]);
// Lotların kırmızı olmayan parçası, statü başına; yolda: bunun yoldaki teslime ayrılmış bölümü.
export const partilerinRedOlmayani = (db: Db, partiIdler: readonly number[]): Promise<{ partiId: number; statuId: number | null; miktar: string; yolda: string }[]> =>
  db.sorgu(`SELECT b.parti_id AS "partiId", b.statu_id AS "statuId", sum(b.miktar)::text AS miktar, sum(y.ayrilan)::text AS yolda
              FROM stok_bakiye b
              CROSS JOIN LATERAL (SELECT LEAST(b.miktar, COALESCE(sum(t.miktar), 0)) AS ayrilan FROM stok_teslim t WHERE t.durum = 'yolda' AND t.kaynak_konum_id = b.konum_id
                AND t.malzeme_id = b.malzeme_id AND t.parti_id = b.parti_id AND t.statu_id IS NOT DISTINCT FROM b.statu_id AND t.kalite_durumu = b.kalite_durumu) y
              WHERE b.parti_id = ANY($1::int[]) AND b.kalite_durumu <> 'red' AND b.miktar > 0 GROUP BY 1, 2 ORDER BY 1, 2 NULLS FIRST`, [partiIdler]);
// Partilerin bütün satırları, yerin koduyla; yolda: yoldaki teslime ayrılan. Sıra, kalitesi değişecek parçanın alındığı sıradır (partininBakiyeleri).
export const partilerinSatirlari = (
  db: Db, partiIdler: readonly number[],
): Promise<{ partiId: number; malzemeId: number; konumId: number; konum: string; statuId: number | null; kalite: KaliteDurumu; miktar: string; yolda: string; }[]> =>
  db.sorgu(`SELECT b.parti_id AS "partiId", b.malzeme_id AS "malzemeId", b.konum_id AS "konumId", k.kod AS konum, b.statu_id AS "statuId", b.kalite_durumu AS kalite, b.miktar::text AS miktar,
                   LEAST(b.miktar, COALESCE((SELECT sum(t.miktar) FROM stok_teslim t WHERE t.durum = 'yolda' AND t.kaynak_konum_id = b.konum_id AND t.malzeme_id = b.malzeme_id
                     AND t.parti_id = b.parti_id AND t.statu_id IS NOT DISTINCT FROM b.statu_id AND t.kalite_durumu = b.kalite_durumu), 0))::text AS yolda
              FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.parti_id = ANY($1::int[]) AND b.miktar > 0 ORDER BY b.parti_id, b.id`, [partiIdler]);
// Üretim lotu numarası ve hatalı parça kararıyla.
export const partilerinUretimLotlari = (db: Db, partiIdler: readonly number[]): Promise<{ partiId: number; lotNo: string | null; kaliteKarari: string | null }[]> =>
  db.sorgu(`SELECT p.id AS "partiId", r.lot_no AS "lotNo", r.kalite_karari AS "kaliteKarari" FROM stok_parti p JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id
             WHERE p.id = ANY($1::int[])`, [partiIdler]);
// Verilen hareketlerden parçayı kırmızıya çeviren (ayiran) ve kırmızıdan çıkaranlar, hareketin ilk lotu ve parçanın o andaki statüsüyle. Kırmızıdan
// kırmızıya olan ve tersi yazılmış hareket dönmez.
export const kirmiziyaCevirenler = (
  db: Db, hareketIdler: readonly number[],
): Promise<{ id: number; partiId: number; uretimEmriId: number | null; statuId: number | null; miktar: string; ayiran: boolean; aciklama: string | null }[]> =>
  db.sorgu(`SELECT h.id, h.parti_id AS "partiId", h.uretim_emri_id AS "uretimEmriId", h.kaynak_statu_id AS "statuId", h.miktar::text AS miktar, h.hedef_kalite_durumu = 'red' AS ayiran, h.aciklama
              FROM stok_hareketi h WHERE h.id = ANY($1::bigint[]) AND h.tur = 'transfer' AND h.parti_id IS NOT NULL AND h.geri_alinan_id IS NULL
               AND (COALESCE(h.kaynak_kalite_durumu, 'serbest') = 'red') <> (COALESCE(h.hedef_kalite_durumu, 'serbest') = 'red')
               AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id) ORDER BY h.id`, [hareketIdler]);
export const karantinaKonumlari = async (db: Db): Promise<Set<number>> => new Set((await db.sorgu<{ id: number }>("SELECT id FROM stok_konum WHERE tur = 'karantina'")).map((x) => x.id));
// Partinin bu karantina konumuna son geldiği (geri alınmamış) taşımanın kaynağı; kaynağı karantina olan ya da mal kabulde doğrudan
// karantinaya giren parti için null. Konumun türü de döner (fasondan dönen parçada kaynak firmadır) ve bugün açık olup olmadığı.
export const karantinaOncesiKonumu = (db: Db, partiId: number, konumId: number): Promise<{ id: number; tur: KonumTuru; aktif: boolean } | null> =>
  db.tek(
    `SELECT h.kaynak_konum_id AS id, k.tur, k.aktif FROM stok_hareketi h JOIN stok_konum k ON k.id = h.kaynak_konum_id
      WHERE h.parti_id = $1 AND h.hedef_konum_id = $2 AND h.tur = 'transfer' AND k.tur <> 'karantina' AND h.geri_alinan_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
      ORDER BY h.id DESC LIMIT 1`, [partiId, konumId]);
// Serbest bırakılan parçanın gidebileceği konumlar: karantina, hurda ve firma (fason, yolda) konumları dışındaki aktif konumlar.
export const karantinaDisiKonumlar = (db: Db): Promise<{ id: number; kod: string; ad: string | null; tur: KonumTuru }[]> =>
  db.sorgu(`SELECT id, kod, ad, tur FROM stok_konum WHERE aktif AND tur NOT IN ('karantina', 'hurda', 'fason', 'yolda', ${TAKIM_YERI_SQL}) ORDER BY kod, id`);
// Ara adımın sayımı azaltılınca parça istasyonda önceki hâline döner: lot orada o güne kadar ters yönde daha çok çevrilmişse hareket geri çevirmedir.
// Sayılan parça önceki istasyondan alınmış olabilir, dönen istasyondakidir.
const GERI_CEVIRME = `(h.tur = 'transfer' AND h.kaynak_kalite_durumu = 'red' AND h.hedef_kalite_durumu = 'red' AND h.kaynak_konum_id = h.hedef_konum_id AND h.kaynak_statu_id IS DISTINCT FROM h.hedef_statu_id
            AND COALESCE((SELECT sum(CASE WHEN o.hedef_statu_id IS NOT DISTINCT FROM h.kaynak_statu_id THEN o.miktar ELSE -o.miktar END) FROM stok_hareketi o
              WHERE o.parti_id = h.parti_id AND o.id < h.id AND o.tur = 'transfer' AND o.hedef_konum_id = h.kaynak_konum_id
                AND ((o.kaynak_statu_id IS NOT DISTINCT FROM h.hedef_statu_id AND o.hedef_statu_id IS NOT DISTINCT FROM h.kaynak_statu_id)
                  OR (o.kaynak_statu_id IS NOT DISTINCT FROM h.kaynak_statu_id AND o.hedef_statu_id IS NOT DISTINCT FROM h.hedef_statu_id))), 0) > 0)`;
// Sayımın girdiği parça; kırmızı yapıldığı sonradan anlaşılıp (eksisi kırmızı lotla kapanıp) kırmızıya alınan da o anda yazılan kırmızı sarftan yapılmıştır.
const SONRADAN_KIRMIZI = `(h.tur = 'transfer' AND h.hedef_kalite_durumu = 'red' AND h.kaynak_kalite_durumu <> 'red' AND h.kaynak_statu_id IS NOT DISTINCT FROM h.hedef_statu_id AND (h.aciklama = '${KUSURLU_GECIS}' OR h.aciklama LIKE '%${EKSI_KAPANDI}%'))`;
const URETIM_GIRISI = `((h.tur = 'giris' AND h.giris_kaynagi IS NOT DISTINCT FROM 'uretim') OR ${SONRADAN_KIRMIZI})`;
// 5383: lotların kırmızıya giren ve kırmızıdan çıkan hareketleri, yazıldığı sırayla (redPaylari okur); boş kalite serbesttir. islem: hareketin yazıldığı
// veritabanı işlemi. Fişi olmayan eski hareket kendi başınadır.
export interface RedHareketiHam {
  id: number; islem: string; tur: string; miktar: string; uretimEmriId: number | null; aciklama: string | null; uretimGirisi: boolean; geriCevirme: boolean; geriAlinanId: number | null; donenCikisId: number | null;
  // Şartlı kabul edilmiş hatalı lotundan başka lota dönüş.
  sartliDonen: boolean;
  // Mikrosaniye, tam sayı.
  zaman: string;
  kaynakPartiId: number | null; kaynakKonumId: number | null; kaynakStatuId: number | null; kaynakKalite: KaliteDurumu;
  hedefPartiId: number | null; hedefKonumId: number | null; hedefStatuId: number | null; hedefKalite: KaliteDurumu;
}
export const partilerinRedHareketleri = (db: Db, partiIdler: readonly number[]): Promise<RedHareketiHam[]> => db.sorgu(
  `SELECT h.id, COALESCE(f.islem_kimligi::text, 'h' || h.id) AS islem, h.tur, h.miktar::text AS miktar, h.uretim_emri_id AS "uretimEmriId", h.aciklama,
          ${URETIM_GIRISI} AS "uretimGirisi", ${GERI_CEVIRME} AS "geriCevirme", h.geri_alinan_id AS "geriAlinanId", d.fason_cikis_hareket_id AS "donenCikisId",
          COALESCE(h.hedef_parti_id <> h.parti_id, false) AND r.kalite_karari IS NOT DISTINCT FROM 'sartli_kabul' AS "sartliDonen", (extract(epoch FROM h.zaman) * 1000000)::bigint::text AS zaman,
          h.parti_id AS "kaynakPartiId", h.kaynak_konum_id AS "kaynakKonumId", h.kaynak_statu_id AS "kaynakStatuId", COALESCE(h.kaynak_kalite_durumu, 'serbest') AS "kaynakKalite",
          COALESCE(h.hedef_parti_id, h.parti_id) AS "hedefPartiId", h.hedef_konum_id AS "hedefKonumId", h.hedef_statu_id AS "hedefStatuId", COALESCE(h.hedef_kalite_durumu, 'serbest') AS "hedefKalite"
     FROM stok_hareketi h LEFT JOIN stok_hareket_fisi_satiri s ON s.hareket_id = h.id LEFT JOIN stok_hareket_fisi f ON f.id = s.fis_id
     LEFT JOIN stok_mal_kabul_satiri d ON d.hareket_id = h.id LEFT JOIN stok_parti p ON p.id = h.parti_id LEFT JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id
    WHERE (h.parti_id = ANY($1::bigint[]) OR h.hedef_parti_id = ANY($1::bigint[])) AND 'red' IN (h.kaynak_kalite_durumu, h.hedef_kalite_durumu)
    ORDER BY h.id`, [partiIdler]);
// 5398: verilen girişlerin sayımlarında yazılan bütün üretim hareketleri: sarf edilen malzeme ile giren ya da adımın hâline çevrilen parça (cevirme).
const CEVIRME = "(h.tur = 'transfer' AND h.parti_id IS NOT NULL AND COALESCE(h.hedef_parti_id, h.parti_id) = h.parti_id AND h.kaynak_statu_id IS DISTINCT FROM h.hedef_statu_id)";
export const sayimHareketleri = (db: Db, girisIdler: readonly number[]): Promise<{
  id: number; islem: string; uretimEmriId: number; aciklama: string | null; giren: boolean; cevirme: boolean; malzemeId: number; statuId: number | null; partiId: number | null; kirmizi: boolean; miktar: string;
}[]> => db.sorgu(
  `SELECT h.id, x.islem_kimligi::text AS islem, h.uretim_emri_id AS "uretimEmriId", h.aciklama, h.tur <> 'cikis' AS giren, h.tur = 'transfer' AND h.kaynak_statu_id IS DISTINCT FROM h.hedef_statu_id AS cevirme, h.malzeme_id AS "malzemeId",
          CASE WHEN h.tur = 'cikis' THEN h.kaynak_statu_id ELSE h.hedef_statu_id END AS "statuId", h.parti_id AS "partiId",
          (CASE WHEN h.tur = 'cikis' THEN h.kaynak_kalite_durumu ELSE h.hedef_kalite_durumu END) IS NOT DISTINCT FROM 'red' AS kirmizi, h.miktar::text AS miktar
     FROM (SELECT DISTINCT f.islem_kimligi, g.uretim_emri_id FROM stok_hareketi g JOIN stok_hareket_fisi_satiri s ON s.hareket_id = g.id JOIN stok_hareket_fisi f ON f.id = s.fis_id
            WHERE g.id = ANY($1::bigint[]) AND f.islem_kimligi IS NOT NULL AND g.uretim_emri_id IS NOT NULL) x
     JOIN stok_hareket_fisi f ON f.islem_kimligi = x.islem_kimligi JOIN stok_hareket_fisi_satiri s ON s.fis_id = f.id
     JOIN stok_hareketi h ON h.id = s.hareket_id AND h.uretim_emri_id = x.uretim_emri_id
    WHERE (h.tur = 'cikis' AND h.cikis_nedeni = 'uretime_sarf') OR ${URETIM_GIRISI} OR ${CEVIRME}
    ORDER BY h.id`, [girisIdler]);
// Lotların kırmızı parçasının sayımla, lot değiştirerek ya da fasondan dönerek girdiği lotlar. Hatalı ayrılan parçanın lotunda kırmızı değildir,
// kararla dönünce yine kırmızı olur.
export const kirmizidanGirenLotlar = async (db: Db, partiIdler: readonly number[]): Promise<number[]> =>
  (await db.sorgu<{ id: number }>(
    `WITH cikan AS (
       SELECT c.id, c.tur, c.parti_id, c.hedef_parti_id, c.uretim_emri_id, f.islem_kimligi
         FROM stok_hareketi c LEFT JOIN stok_hareket_fisi_satiri s ON s.hareket_id = c.id LEFT JOIN stok_hareket_fisi f ON f.id = s.fis_id
        WHERE c.parti_id = ANY($1::bigint[]) AND c.tur IN ('cikis', 'transfer') AND (c.kaynak_kalite_durumu = 'red' OR (c.hedef_kalite_durumu = 'red' AND c.hedef_parti_id <> c.parti_id)))
     SELECT DISTINCT y.id::int AS id FROM (
       SELECT c.hedef_parti_id AS id FROM cikan c WHERE c.tur = 'transfer'
       UNION SELECT h.parti_id FROM cikan c JOIN stok_hareket_fisi f ON f.islem_kimligi = c.islem_kimligi JOIN stok_hareket_fisi_satiri s ON s.fis_id = f.id
               JOIN stok_hareketi h ON h.id = s.hareket_id AND h.uretim_emri_id = c.uretim_emri_id
              WHERE c.tur = 'cikis' AND h.hedef_kalite_durumu = 'red' AND (${URETIM_GIRISI} OR ${CEVIRME})
       UNION SELECT h.parti_id FROM cikan c JOIN stok_mal_kabul_satiri d ON d.fason_cikis_hareket_id = c.id JOIN stok_hareketi h ON h.id = d.hareket_id WHERE h.hedef_kalite_durumu = 'red'
     ) y WHERE y.id IS NOT NULL AND y.id <> ALL($1::bigint[]) ORDER BY 1`, [partiIdler])).map((x) => x.id);
// Parçanın, kararı beklerken kırmızı olmuş ya da kırmızı sayılmış payı bulunabilecek lotları; çoğu kararda yoktur ve paylar hesaplanmaz.
export const bekleyeniKirmiziPartiler = async (db: Db, malzemeId: number, statuId: number | null): Promise<number[]> =>
  (await db.sorgu<{ id: number }>(
    `SELECT DISTINCT b.parti_id::int AS id FROM stok_bakiye b
      WHERE b.malzeme_id = $1 AND b.statu_id IS NOT DISTINCT FROM $2 AND b.kalite_durumu = 'red' AND b.miktar > 0 AND ${HATALI_PAYI_DEGIL_SQL('b')}
        AND EXISTS (SELECT 1 FROM stok_hareketi h
                     WHERE h.parti_id = b.parti_id AND h.hedef_kalite_durumu = 'red' AND (h.kaynak_kalite_durumu = 'karar_bekliyor' OR h.aciklama LIKE '%${KARARINI_BEKLER}'))
      ORDER BY 1`, [malzemeId, statuId])).map((x) => x.id);
// Lotların dolu satırları, her yerde, kimlik sırasıyla.
export const partiSatirlariniKilitle = (db: Db, partiIdler: readonly number[]): Promise<unknown[]> => db.sorgu(
  'SELECT b.id FROM stok_bakiye b WHERE b.parti_id = ANY($1::bigint[]) AND b.miktar <> 0 ORDER BY b.id FOR UPDATE OF b', [partiIdler]);
// Hepsi çıkmış lotun kilitlenecek satırı yoktur: uygunsuzluğun kaydı ile çıkışın geri alınması bu kilitte sıraya girer.
export const uygunsuzlukLotuKilidi = async (db: Db, partiIdler: readonly number[]): Promise<void> => {
  for (const id of [...new Set(partiIdler)].sort((a, b) => a - b)) await islemKilidiAl(db, 'stok_uygunsuzluk_lotu', id);
};
// Lotların kararı beklemiş ya da kırmızı olmuş parçasının hareketlerinde adı geçen emirler ve lotların kendi emri.
export const partilerinKararEmirleri = async (db: Db, partiIdler: readonly number[]): Promise<number[]> =>
  (await db.sorgu<{ id: number }>(
    `SELECT h.uretim_emri_id AS id FROM stok_hareketi h
      WHERE h.parti_id = ANY($1::bigint[]) AND h.uretim_emri_id IS NOT NULL AND (h.kaynak_kalite_durumu <> 'serbest' OR h.hedef_kalite_durumu <> 'serbest')
     UNION SELECT p.uretim_emri_id FROM stok_parti p WHERE p.id = ANY($1::bigint[]) AND p.uretim_emri_id IS NOT NULL`, [partiIdler])).map((x) => x.id);
// Lotların adımdan geçmiş parçasının hareketlerinde adı geçen emirler.
export const lotlardanIsleyenEmirler = async (db: Db, partiIdler: readonly number[]): Promise<number[]> =>
  (await db.sorgu<{ id: number }>(
    `SELECT DISTINCT h.uretim_emri_id AS id FROM stok_hareketi h
      WHERE h.parti_id = ANY($1::bigint[]) AND h.uretim_emri_id IS NOT NULL AND h.hedef_statu_id IS NOT NULL ORDER BY 1`, [partiIdler])).map((x) => x.id);
export async function hareketPartileri(db: Db, hareketIdler: readonly number[]): Promise<Map<number, number>> {
  if (hareketIdler.length === 0) return new Map();
  const l = await db.sorgu<{ id: number; partiId: number }>(
    'SELECT id, parti_id AS "partiId" FROM stok_hareketi WHERE id = ANY($1::bigint[]) AND parti_id IS NOT NULL', [[...new Set(hareketIdler)]]);
  return new Map(l.map((x) => [Number(x.id), Number(x.partiId)]));
}
// Birden çok bakiye satırına dokunan komut önce hepsini kimlik sırasıyla kilitler: ters yönlü iki aktarım (A'dan B'ye, B'den A'ya)
// satırları aynı sırayla beklediği için birbirini kilitlemez. Olmayan satır kilitlenmez; açılışı ON CONFLICT ile yarışsızdır.
export interface BakiyeAnahtari { malzemeId: number; konumId: number; partiId: number | null; statuId: number | null; kaliteDurumu: KaliteDurumu }
export const bakiyeleriKilitle = (db: Db, a: readonly BakiyeAnahtari[]): Promise<unknown[]> => db.sorgu(
  `SELECT b.id FROM stok_bakiye b JOIN unnest($1::int[], $2::int[], $3::bigint[], $4::int[], $5::text[]) AS a(m, k, p, s, q)
     ON b.malzeme_id = a.m AND b.konum_id = a.k AND b.parti_id IS NOT DISTINCT FROM a.p AND b.statu_id IS NOT DISTINCT FROM a.s AND b.kalite_durumu = a.q
   ORDER BY b.id FOR UPDATE OF b`,
  [a.map((x) => x.malzemeId), a.map((x) => x.konumId), a.map((x) => x.partiId), a.map((x) => x.statuId), a.map((x) => x.kaliteDurumu)],
);
// Birkaç parçanın bütün satırları tek kimlik sırasıyla: parçalar ayrı ayrı kilitlenseydi iki iş birbirini ters sırada beklerdi. konumlar null: her yer.
export const parcaSatirlariniKilitle = (db: Db, parcalar: readonly { malzemeId: number; statuId: number | null }[], konumlar: readonly number[] | null, bosu: number | null = null): Promise<unknown[]> => db.sorgu(
  `SELECT b.id FROM stok_bakiye b
    WHERE EXISTS (SELECT 1 FROM unnest($1::int[], $2::int[]) AS a(m, s) WHERE b.malzeme_id = a.m AND b.statu_id IS NOT DISTINCT FROM a.s)
      AND ($3::int[] IS NULL OR b.konum_id = ANY($3)) AND (b.miktar <> 0 OR $3::int[] IS NOT NULL OR b.konum_id = $4)
    ORDER BY b.id FOR UPDATE OF b`,
  [parcalar.map((p) => p.malzemeId), parcalar.map((p) => p.statuId), konumlar === null ? null : [...konumlar], bosu],
);
// 5235: emirlerin lotlarındaki parçanın dolu satırları, her yerde, kimlik sırasıyla.
export const lotSatirlariniKilitle = (db: Db, malzemeId: number, emirler: readonly number[]): Promise<unknown[]> => db.sorgu(
  `SELECT b.id FROM stok_bakiye b WHERE b.malzeme_id = $1 AND b.miktar <> 0 AND b.parti_id IN (SELECT p.id FROM stok_parti p WHERE p.uretim_emri_id = ANY($2::int[]))
    ORDER BY b.id FOR UPDATE OF b`, [malzemeId, [...emirler]]);
// 4592: rafa yerleştirmenin bakiye satırı (kimlikle; kilitsiz okunur, kilit anahtarla alınır).
export const bakiyeKimlikle = (db: Db, id: number): Promise<BakiyeHam | null> => db.tek(`${BAKIYE_SECIMI} WHERE b.id = $1`, [id]);
// 4592: kabul alanındaki kullanılabilir (serbest ya da şartlı) artı bakiye satırları, yoldaki teslime ayrılan düşülmüş; en eski gelen önce.
// Mal kabul satırı lotun son mal kabul satırıdır (GKK özeti o satıra bağlıdır); lotsuz satırda null.
export interface KabuldekiLotHam {
  bakiyeId: number; malzemeId: number; partiId: number | null; lotNo: string | null; konumKod: string; kaliteDurumu: KaliteDurumu;
  miktar: string; konumaGelis: string | null; malKabulSatirId: number | null; belgeNo: string | null; teslimNo: string | null;
  konumTur: KonumTuru; statuId: number | null; teslimEmriId: number | null; depoIstasyonId: number | null;
}
// 4656: depo zeminindeki bakiye, oraya teslimle geldiyse (teslim, bakiyenin konuma gelişinden sonra ya da aynı anda alınmış) rafa
// konana kadar iştir; zeminde başka yoldan duran (bilerek yerleştirilmiş) stok iş olmaz. 4685: verilen depo istasyonlarının konumundaki
// bakiye nasıl gelirse gelsin iştir (istasyon kalıcı yer değildir).
export const kabuldekiLotlar = (db: Db, sinir: number, depoIstasyonlari: readonly number[]): Promise<KabuldekiLotHam[]> => db.sorgu(
  `SELECT b.id::int AS "bakiyeId", b.malzeme_id AS "malzemeId", b.parti_id AS "partiId", p.lot_no AS "lotNo", k.kod AS "konumKod", b.kalite_durumu AS "kaliteDurumu",
          (b.miktar - COALESCE(y.m, 0))::text AS miktar, ${zamanMetni('b.konuma_gelis')} AS "konumaGelis", s.id::int AS "malKabulSatirId", s.no AS "belgeNo", tz.no AS "teslimNo",
          k.tur AS "konumTur", b.statu_id AS "statuId", tz.emir AS "teslimEmriId", CASE WHEN k.tur = 'istasyon' THEN k.istasyon_id END AS "depoIstasyonId"
     FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id LEFT JOIN stok_parti p ON p.id = b.parti_id
     LEFT JOIN LATERAL (SELECT sum(t.miktar) AS m FROM stok_teslim t WHERE t.durum = 'yolda' AND t.kaynak_konum_id = b.konum_id AND t.malzeme_id = b.malzeme_id
                          AND t.parti_id IS NOT DISTINCT FROM b.parti_id AND t.statu_id IS NOT DISTINCT FROM b.statu_id AND t.kalite_durumu = b.kalite_durumu) y ON true
     LEFT JOIN LATERAL (SELECT ms.id, mk.no FROM stok_mal_kabul_satiri ms JOIN stok_mal_kabul mk ON mk.id = ms.mal_kabul_id
                         WHERE b.parti_id IS NOT NULL AND ms.parti_id = b.parti_id ORDER BY ms.id DESC LIMIT 1) s ON true
     LEFT JOIN LATERAL (SELECT t.no, t.uretim_emri_id AS emir FROM stok_teslim t WHERE (k.tur = 'depo_zemini' OR k.istasyon_id = ANY($2::int[])) AND t.durum = 'teslim' AND t.hedef_konum_id = b.konum_id
                          AND t.malzeme_id = b.malzeme_id AND t.parti_id IS NOT DISTINCT FROM b.parti_id AND t.statu_id IS NOT DISTINCT FROM b.statu_id
                          AND t.kapanis >= b.konuma_gelis ORDER BY t.kapanis DESC, t.id DESC LIMIT 1) tz ON true
    WHERE (k.tur = 'kabul' OR tz.no IS NOT NULL OR (k.tur = 'istasyon' AND k.istasyon_id = ANY($2::int[]))) AND b.kalite_durumu IN ('serbest', 'sartli') AND b.miktar - COALESCE(y.m, 0) > 0
    ORDER BY b.konuma_gelis DESC NULLS LAST, b.id DESC LIMIT $1`, [sinir, depoIstasyonlari]);
// 5440: verilen bakiyelerden, bugünkü yerine bir istasyondan teslimle gelenlerin istasyonu (son teslim).
export const bakiyelerinIstasyonu = (db: Db, idler: readonly number[]): Promise<{ id: number; istasyonId: number; birakildi: boolean }[]> => idler.length === 0 ? Promise.resolve([]) : db.sorgu(
  `SELECT id, istasyon AS "istasyonId", birakildi FROM (
     SELECT DISTINCT ON (b.id) b.id::int AS id, kk.istasyon_id AS istasyon, t.kapatan_kisi_id = t.gonderen_kisi_id AS birakildi FROM stok_bakiye b
       JOIN stok_teslim t ON t.hedef_konum_id = b.konum_id AND t.malzeme_id = b.malzeme_id AND t.parti_id IS NOT DISTINCT FROM b.parti_id
        AND t.statu_id IS NOT DISTINCT FROM b.statu_id AND t.durum = 'teslim' AND t.kapanis >= b.konuma_gelis
       JOIN stok_konum kk ON kk.id = t.kaynak_konum_id
      WHERE b.id = ANY($1::bigint[]) ORDER BY b.id, t.kapanis DESC, t.id DESC) x
    WHERE istasyon IS NOT NULL`, [[...idler]]);
// 5136: bakiyeyi bugünkü yerine getiren: teslimle geldiyse gönderen, yoksa geliş anındaki hareketi yazan (mal kabul eden, taşıyan).
export const bakiyeGetirenleri = (db: Db, idler: readonly number[]): Promise<{ id: number; kisiId: number | null }[]> => db.sorgu(
  // Teslim tek geçişte birleşir: hedef ve kapanışa uyan dizin yok, satır başına arama teslim sayısıyla yavaşlar.
  `WITH b AS (SELECT id, malzeme_id, konum_id, parti_id, statu_id, konuma_gelis FROM stok_bakiye WHERE id = ANY($1::bigint[])),
     t AS (SELECT DISTINCT ON (b.id) b.id, x.gonderen_kisi_id AS kisi FROM b JOIN stok_teslim x ON x.hedef_konum_id = b.konum_id AND x.malzeme_id = b.malzeme_id AND x.kapanis = b.konuma_gelis
             AND x.parti_id IS NOT DISTINCT FROM b.parti_id AND x.statu_id IS NOT DISTINCT FROM b.statu_id WHERE x.durum = 'teslim' ORDER BY b.id, x.id DESC)
   SELECT b.id::int AS id, COALESCE(t.kisi, h.kisi) AS "kisiId" FROM b LEFT JOIN t ON t.id = b.id
     LEFT JOIN LATERAL (SELECT x.kisi_id AS kisi FROM stok_hareketi x WHERE x.hedef_konum_id = b.konum_id AND x.malzeme_id = b.malzeme_id
                          AND x.parti_id IS NOT DISTINCT FROM b.parti_id AND x.tur IN ('giris', 'transfer', 'sayim_fazla') AND x.zaman = b.konuma_gelis
                          AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = x.id) ORDER BY x.id DESC LIMIT 1) h ON true`, [[...idler]]);
export const konumBakiyeleri = (db: Db, konumId: number): Promise<BakiyeHam[]> => db.sorgu(`${BAKIYE_SECIMI} WHERE b.konum_id = $1 ORDER BY b.ilk_giris, b.id`, [konumId]);
// Konumdan işlenecek ya da gönderilecek satırlar: hatalı parçanın payı kendi yolundan gider.
export const konumunIsBakiyeleri = (db: Db, konumId: number): Promise<BakiyeHam[]> =>
  db.sorgu(`${BAKIYE_SECIMI} WHERE b.konum_id = $1 AND ${HATALI_PAYI_DEGIL_SQL('b')} ORDER BY b.ilk_giris, b.id`, [konumId]);
export const malzemeBakiyeleri = (db: Db, malzemeId: number): Promise<BakiyeHam[]> =>
  db.sorgu(`${BAKIYE_SECIMI} WHERE b.malzeme_id = $1 ORDER BY b.ilk_giris, b.id`, [malzemeId]);
export const malzemelerinBakiyeleri = (db: Db, malzemeIdler: readonly number[]): Promise<BakiyeHam[]> => malzemeIdler.length === 0 ? Promise.resolve([])
  : db.sorgu(`${BAKIYE_SECIMI} WHERE b.malzeme_id = ANY($1::int[]) ORDER BY b.ilk_giris, b.id`, [[...malzemeIdler]]);
export const lotsuzHalliMalzemeler = async (db: Db, konumId: number): Promise<number[]> => (await db.sorgu<{ m: number }>(
  "SELECT DISTINCT malzeme_id AS m FROM stok_bakiye WHERE konum_id = $1 AND parti_id IS NULL AND statu_id IS NOT NULL AND kalite_durumu = 'serbest' ORDER BY 1", [konumId])).map((x) => x.m);
// 5048: konumda lotsuz işlenmiş parçayı onaylı eksiyle çekmiş hareketi olan malzemeler; satırı bütünüyle örtülmüş parça bakiyede görünmez.
export const konumunLotsuzEksiliMalzemeleri = async (db: Db, konumId: number): Promise<number[]> => (await db.sorgu<{ m: number }>(
  'SELECT DISTINCT malzeme_id AS m FROM stok_hareketi WHERE onayli_eksi AND kaynak_konum_id = $1 AND parti_id IS NULL AND kaynak_statu_id IS NOT NULL ORDER BY 1', [konumId])).map((x) => x.m);
export const serbestBakiyeler = (db: Db, malzemeId: number): Promise<BakiyeHam[]> =>
  db.sorgu(`${BAKIYE_SECIMI} WHERE b.malzeme_id = $1 AND b.statu_id IS NULL AND b.kalite_durumu = 'serbest' ORDER BY b.ilk_giris, b.id`, [malzemeId]);
export const serbestBakiyelerToplu = (db: Db, malzemeIdler: readonly number[]): Promise<BakiyeHam[]> => malzemeIdler.length === 0 ? Promise.resolve([])
  : db.sorgu(`${BAKIYE_SECIMI} WHERE b.malzeme_id = ANY($1::int[]) AND b.statu_id IS NULL AND b.kalite_durumu = 'serbest' ORDER BY b.ilk_giris, b.id`, [[...malzemeIdler]]);
// Götürülecek önerisi (4868): serbest bakiyenin yoldaki teslime ve arabalara (bütün kişilerin sepeti) giden payı.
export const gozdenAyrilanlar = (db: Db, malzemeIdler: readonly number[]): Promise<{ malzemeId: number; konumId: number; partiId: number | null; miktar: string }[]> => malzemeIdler.length === 0 ? Promise.resolve([])
  : db.sorgu(`SELECT malzeme_id AS "malzemeId", konum_id AS "konumId", parti_id AS "partiId", sum(miktar)::text AS miktar FROM (
       SELECT malzeme_id, kaynak_konum_id AS konum_id, parti_id, miktar FROM stok_teslim WHERE durum = 'yolda' AND malzeme_id = ANY($1::int[]) AND statu_id IS NULL AND kalite_durumu = 'serbest'
       UNION ALL SELECT malzeme_id, kaynak_konum_id, parti_id, miktar FROM stok_sepet_satiri WHERE malzeme_id = ANY($1::int[]) AND kaynak_konum_id IS NOT NULL) x
     GROUP BY malzeme_id, konum_id, parti_id`, [[...malzemeIdler]]);
export const gozdekiPartiler = async (db: Db, malzemeId: number, konumId: number, kalite: KaliteDurumu | null = 'serbest'): Promise<(number | null)[]> =>
  (await db.sorgu<{ partiId: number | null }>(
    `SELECT parti_id AS "partiId" FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id IS NULL AND ($3::text IS NULL OR kalite_durumu = $3)
      GROUP BY parti_id ORDER BY min(ilk_giris), min(id)`,
    [malzemeId, konumId, kalite])).map((r) => r.partiId);
// konumaGelis: parça yerinden kıpırdamadan başka lota geçtiyse geldiği satırınki.
export interface BakiyeYeni { konumaGelis?: string | null; malzemeId: number; konumId: number; partiId: number | null; statuId: number | null; kaliteDurumu: KaliteDurumu; miktar: string; ilkGiris: string | null; ambalajTur: string | null; ambalajOlcu: string | null; uzunluk: string | null; genislik: string | null; yukseklik: string | null; ambalajAdet: number | null }
export const bakiyeEkle = (db: Db, b: BakiyeYeni): Promise<unknown[]> => db.sorgu(
  `INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, miktar, ilk_giris, ambalaj_tur, ambalaj_olcu, ambalaj_uzunluk_cm, ambalaj_genislik_cm, ambalaj_yukseklik_cm, ambalaj_adet, statu_id, kalite_durumu, konuma_gelis)
   VALUES ($1, $2, $3, $4, COALESCE($5::timestamptz, now()), $6, $7, $8, $9, $10, $11, $12, $13, COALESCE($14::timestamptz, now()))
   ON CONFLICT ON CONSTRAINT stok_bakiye_tek DO NOTHING RETURNING id`,
  [b.malzemeId, b.konumId, b.partiId, b.miktar, b.ilkGiris, b.ambalajTur, b.ambalajOlcu, b.uzunluk, b.genislik, b.yukseklik, b.ambalajAdet, b.statuId, b.kaliteDurumu, b.konumaGelis ?? null],
);
export const bakiyeGuncelle = (db: Db, id: number, miktar: string, ilkGiris: string, ambalajAdet: number | null): Promise<unknown[]> =>
  db.sorgu('UPDATE stok_bakiye SET miktar = $2, ilk_giris = $3, ambalaj_adet = $4 WHERE id = $1 RETURNING id', [id, miktar, ilkGiris, ambalajAdet]);
// 2224-2 b: satırın bu konuma gelişi hareketlerden yenilenir (göç 20261107171006 ile aynı kural): konuma giren hareketler yeniden
// eskiye toplanır, eldeki miktarı karşılayan giriş anı alınır; aynı konumdaki statü ve kalite değişimi ve geri alınan giriş
// sayılmaz. Hareket bulunmazsa (hareketi bakiyeden sonra yazan akış) var olan değer kalır.
export const konumaGelisYenile = (db: Db, id: number): Promise<unknown[]> => db.sorgu(
  `UPDATE stok_bakiye b SET konuma_gelis = COALESCE((
     SELECT z.zaman FROM (
       SELECT h.zaman, sum(h.miktar) OVER (ORDER BY h.zaman DESC, h.id DESC) AS toplam
       FROM stok_hareketi h
       WHERE h.hedef_konum_id = b.konum_id AND h.malzeme_id = b.malzeme_id AND h.parti_id IS NOT DISTINCT FROM b.parti_id
         AND h.tur IN ('giris', 'transfer', 'sayim_fazla') AND h.kaynak_konum_id IS DISTINCT FROM h.hedef_konum_id
         AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
     ) z
     ORDER BY (z.toplam < b.miktar), CASE WHEN z.toplam >= b.miktar THEN z.toplam ELSE -z.toplam END
     LIMIT 1), b.konuma_gelis)
   WHERE b.id = $1 RETURNING b.id`, [id]);
export const bakiyeSil = (db: Db, id: number): Promise<unknown[]> => db.sorgu('DELETE FROM stok_bakiye WHERE id = $1 RETURNING id', [id]);

// ---- Parti ----------------------------------------------------------------------------------------------------------------
const PARTI_SECIMI = `SELECT p.id, p.malzeme_id AS "malzemeId", p.lot_no AS "lotNo", p.tedarikci_parti_no AS "tedarikciPartiNo", p.dokum_no AS "dokumNo", p.sertifika_no AS "sertifikaNo",
  p.uretim_emri_id AS "uretimEmriId", ${zamanMetni('p.kayit_zamani')} AS "kayitZamani",
  COALESCE((SELECT sum(b.miktar) FROM stok_bakiye b WHERE b.parti_id = p.id), 0)::text AS eldeki`;
export const partiBul = (db: Db, id: number): Promise<PartiHam | null> => db.tek(`${PARTI_SECIMI} FROM stok_parti p WHERE p.id = $1`, [id]);
export const lotNoylaParti = (db: Db, lotNo: string): Promise<PartiHam | null> => db.tek(`${PARTI_SECIMI} FROM stok_parti p WHERE upper(p.lot_no) = upper($1)`, [lotNo]);
export const lotBakiyeleri = (db: Db, partiId: number): Promise<BakiyeHam[]> =>
  db.sorgu(`${BAKIYE_SECIMI} WHERE b.parti_id = $1 ORDER BY b.ilk_giris, b.id`, [partiId]);
export interface LotEtiketiHam {
  partiId: number; lotNo: string; malzemeId: number; tedarikciPartiNo: string | null; dokumNo: string | null; sertifikaNo: string | null;
  giris: string; miktar: string | null; belgeNo: string | null; sira: number | null;
}
const LOT_ETIKETI_SECIMI = `p.id AS "partiId", p.lot_no AS "lotNo", p.malzeme_id AS "malzemeId", p.tedarikci_parti_no AS "tedarikciPartiNo",
  p.dokum_no AS "dokumNo", p.sertifika_no AS "sertifikaNo"`;
export const malKabulLotEtiketleri = (db: Db, malKabulId: number): Promise<LotEtiketiHam[]> => db.sorgu(
  `SELECT ${LOT_ETIKETI_SECIMI}, ${zamanMetni('mk.zaman')} AS giris, s.sayilan_miktar::text AS miktar, mk.no AS "belgeNo", s.sira::int AS sira
     FROM stok_mal_kabul_satiri s JOIN stok_mal_kabul mk ON mk.id = s.mal_kabul_id JOIN stok_parti p ON p.id = s.parti_id
    WHERE s.mal_kabul_id = $1 ORDER BY s.sira`, [malKabulId]);
// Yeniden basımda miktar ve belge lotun ilk mal kabulündendir; üretim partisinde mal kabul yoktur, alanlar null kalır.
export const partiLotEtiketi = (db: Db, partiId: number): Promise<LotEtiketiHam | null> => db.tek(
  `SELECT ${LOT_ETIKETI_SECIMI}, ${zamanMetni('COALESCE(k.zaman, p.kayit_zamani)')} AS giris, k.miktar, k.no AS "belgeNo", NULL::int AS sira
     FROM stok_parti p LEFT JOIN LATERAL (
       SELECT mk.zaman, s.sayilan_miktar::text AS miktar, mk.no FROM stok_mal_kabul_satiri s JOIN stok_mal_kabul mk ON mk.id = s.mal_kabul_id
        WHERE s.parti_id = p.id ORDER BY s.id LIMIT 1) k ON true
    WHERE p.id = $1`, [partiId]);
// 3124 a: malzeme etiketi bakiye başınadır (lot, konum, kalite durumu); lotun mal kabul bilgisi ilk mal kabul satırından (mal kabul
// seçiminde o satırdan). Boş bakiye etikete girmez; stoğu kalmamış lot durumsuz tek satır verir. Sıra istenen sıradır.
export interface MalzemeEtiketiHam extends Omit<LotEtiketiHam, 'miktar' | 'sira'> {
  bakiyeId: number | null; konumKod: string | null; konumTur: KonumTuru | null; miktar: string | null; kaliteDurumu: KaliteDurumu | null; girisMiktar: string | null;
  malKabulSatirId: number | null; siparisSatirId: number | null; statuId: number | null;
  // Mal kabul GKK'ya gönderdiyse giriş hareketi hedef kalite durumu taşır; kart ayarı sonradan değişse de girişte olan okunur.
  gkkyeGirdi: boolean | null;
}
export type MalzemeEtiketiKaynagi = { partiId: number } | { malKabulId: number } | { bakiyeIdler: readonly number[] };
const ILK_KABUL_SATIRI = (parti: string) => `(SELECT s.id FROM stok_mal_kabul_satiri s WHERE s.parti_id = ${parti} ORDER BY s.id LIMIT 1)`;
export function malzemeEtiketleri(db: Db, a: MalzemeEtiketiKaynagi): Promise<MalzemeEtiketiHam[]> {
  const [kaynak, parametre] = 'bakiyeIdler' in a
    ? [`SELECT b.parti_id, b.id AS bakiye_id, ${ILK_KABUL_SATIRI('b.parti_id')} AS satir_id, array_position($1::int[], b.id::int) AS sira
         FROM stok_bakiye b WHERE b.id = ANY($1::int[]) AND b.parti_id IS NOT NULL`, [...a.bakiyeIdler]]
    : 'partiId' in a
      ? [`SELECT p.id AS parti_id, NULL::bigint AS bakiye_id, ${ILK_KABUL_SATIRI('p.id')} AS satir_id, 1 AS sira FROM stok_parti p WHERE p.id = $1`, a.partiId]
      // Aynı lot belgede birden çok satırdaysa (var olan lota giriş, başlangıç stoğu) lot bir kez, ilk satırıyla gelir: etiket bakiye başınadır.
      : [`SELECT DISTINCT ON (s.parti_id) s.parti_id, NULL::bigint AS bakiye_id, s.id AS satir_id, s.sira
           FROM stok_mal_kabul_satiri s WHERE s.mal_kabul_id = $1 AND s.parti_id IS NOT NULL ORDER BY s.parti_id, s.sira`, a.malKabulId];
  return db.sorgu<MalzemeEtiketiHam>(
    `WITH kaynak AS (${kaynak})
     SELECT ${LOT_ETIKETI_SECIMI}, b.id::int AS "bakiyeId", b.statu_id AS "statuId", k.kod AS "konumKod", k.tur AS "konumTur", b.miktar::text AS miktar, b.kalite_durumu AS "kaliteDurumu",
            ${zamanMetni('COALESCE(mk.zaman, p.kayit_zamani)')} AS giris, s.sayilan_miktar::text AS "girisMiktar", mk.no AS "belgeNo",
            s.id::int AS "malKabulSatirId", s.siparis_satir_id AS "siparisSatirId",
            CASE WHEN s.id IS NULL THEN NULL ELSE h.hedef_kalite_durumu IS NOT NULL END AS "gkkyeGirdi"
       FROM kaynak JOIN stok_parti p ON p.id = kaynak.parti_id
       LEFT JOIN stok_mal_kabul_satiri s ON s.id = kaynak.satir_id LEFT JOIN stok_mal_kabul mk ON mk.id = s.mal_kabul_id
       LEFT JOIN stok_hareketi h ON h.id = s.hareket_id
       LEFT JOIN stok_bakiye b ON b.parti_id = p.id AND b.miktar > 0 AND (kaynak.bakiye_id IS NULL OR b.id = kaynak.bakiye_id)
       LEFT JOIN stok_konum k ON k.id = b.konum_id
      WHERE kaynak.bakiye_id IS NULL OR b.id IS NOT NULL
      ORDER BY kaynak.sira, b.ilk_giris, b.id`, [parametre]);
}
export interface PartiAnahtari { malzemeId: number; tedarikciPartiNo: string | null; dokumNo: string | null; sertifikaNo: string | null; uretimEmriId: number | null; kisiId: number }
// Var olan parti yalnız emirle bulunur; mal kabulün her gelişi yeni lottur (#124). Refakat kartının partisi emir partisi değildir (#126).
export const emirPartisiBul = async (db: Db, malzemeId: number, uretimEmriId: number): Promise<number | null> =>
  (await db.tek<{ id: number }>('SELECT id FROM stok_parti WHERE malzeme_id = $1 AND uretim_emri_id = $2 AND refakat_partisi_id IS NULL', [malzemeId, uretimEmriId]))?.id ?? null;
// Eşzamanlı açışta ikincisi çakışmayı yakalar (null) ve var olanı okur.
export const partiAc = async (db: Db, p: PartiAnahtari & { lotNo: string; parcaRevizyonu: string | null }): Promise<number | null> =>
  (await db.tek<{ id: number }>(
    `INSERT INTO stok_parti (malzeme_id, tedarikci_parti_no, dokum_no, sertifika_no, uretim_emri_id, acan_kisi_id, lot_no, parca_revizyonu)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (malzeme_id, uretim_emri_id) WHERE uretim_emri_id IS NOT NULL AND refakat_partisi_id IS NULL
     DO NOTHING RETURNING id`,
    [p.malzemeId, p.tedarikciPartiNo, p.dokumNo, p.sertifikaNo, p.uretimEmriId, p.kisiId, p.lotNo, p.parcaRevizyonu],
  ))?.id ?? null;
// Refakat kartıyla sayılan parçanın partisi (malzeme, kart başına bir; #126).
export const refakatCiktiPartisiBul = async (db: Db, malzemeId: number, refakatPartisiId: number): Promise<number | null> =>
  (await db.tek<{ id: number }>('SELECT id FROM stok_parti WHERE malzeme_id = $1 AND refakat_partisi_id = $2', [malzemeId, refakatPartisiId]))?.id ?? null;
export const refakatCiktiPartisiAc = async (
  db: Db, p: { malzemeId: number; uretimEmriId: number; refakatPartisiId: number; kisiId: number; lotNo: string; parcaRevizyonu: string | null },
): Promise<number | null> =>
  (await db.tek<{ id: number }>(
    `INSERT INTO stok_parti (malzeme_id, uretim_emri_id, refakat_partisi_id, acan_kisi_id, lot_no, parca_revizyonu) VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (malzeme_id, refakat_partisi_id) WHERE refakat_partisi_id IS NOT NULL DO NOTHING RETURNING id`,
    [p.malzemeId, p.uretimEmriId, p.refakatPartisiId, p.kisiId, p.lotNo, p.parcaRevizyonu],
  ))?.id ?? null;
// Kartın lotu ve kartla sayılan parçaların partileri: sayım bunları önce kullanır.
export const refakatStokPartileri = async (db: Db, kartlar: readonly number[]): Promise<number[]> =>
  (await db.sorgu<{ id: number }>(
    `SELECT parti_id AS id FROM stok_refakat_partisi WHERE id = ANY($1::int[]) AND parti_id IS NOT NULL
     UNION SELECT id FROM stok_parti WHERE refakat_partisi_id = ANY($1::int[])`, [kartlar],
  )).map((r) => r.id);
// 4753: numaralı lotların kendi partileri; ayrıldıkları mal kabul lotu (parti_id) dışarıda.
export const lotlarinKendiPartileri = async (db: Db, lotlar: readonly number[]): Promise<number[]> =>
  (await db.sorgu<{ id: number }>('SELECT id FROM stok_parti WHERE refakat_partisi_id = ANY($1::int[])', [lotlar])).map((r) => r.id);
// Partinin kaynağı (Soru 126 b): mal kabul lotu (emirsiz) ya da kartla sayılmış üretim partisi; ikisi de değilse kartsız emir partisi.
export const partiKaynagi = (db: Db, id: number): Promise<{ uretimEmriId: number | null; refakatPartisiId: number | null; malzemeId: number } | null> =>
  db.tek('SELECT uretim_emri_id AS "uretimEmriId", refakat_partisi_id AS "refakatPartisiId", malzeme_id AS "malzemeId" FROM stok_parti WHERE id = $1', [id]);
export interface PartiKaynagi { uretimEmriId: number | null; malzemeId: number }
export const partilerinKaynagi = async (db: Db, partiIdler: readonly number[]): Promise<Map<number, PartiKaynagi>> =>
  new Map(partiIdler.length === 0 ? [] : (await db.sorgu<PartiKaynagi & { id: number }>(
    'SELECT id::int AS id, uretim_emri_id::int AS "uretimEmriId", malzeme_id::int AS "malzemeId" FROM stok_parti WHERE id = ANY($1::bigint[])', [partiIdler])).map(({ id, ...k }) => [id, k]));
export const refakatUretimiVar = async (db: Db, refakatPartisiId: number): Promise<boolean> =>
  (await db.tek<{ var: boolean }>('SELECT EXISTS (SELECT 1 FROM stok_parti WHERE refakat_partisi_id = $1) AS var', [refakatPartisiId]))?.var ?? false;
// Açılış sayımının bekleyen satırı lot no'yu kart onayından önce ayırır (4596): numara ikisinde de boş olmalı.
export const lotNoVarMi = async (db: Db, no: string): Promise<boolean> =>
  (await db.tek('SELECT 1 FROM stok_parti WHERE lot_no = $1 UNION ALL SELECT 1 FROM stok_acilis_satiri WHERE lot_no = $1 LIMIT 1', [no])) !== null;
export interface PartiSuzgeci { malzemeId?: number | undefined; metin?: string | undefined }
const partiSuzgeci = (s: PartiSuzgeci) => ({
  sql: `FROM stok_parti p WHERE ($1::int IS NULL OR p.malzeme_id = $1) AND ($2::text IS NULL OR ${S('p.lot_no')} LIKE $2 OR ${S('p.tedarikci_parti_no')} LIKE $2
        OR ${S('p.dokum_no')} LIKE $2 OR ${S('p.sertifika_no')} LIKE $2)`,
  p: [s.malzemeId ?? null, icinde(s.metin)],
});
export const PARTI_SIRALAMASI: SiralamaTanimi<'kayitZamani' | 'partiNo'> = {
  sutunlar: { kayitZamani: 'p.kayit_zamani', partiNo: 'p.tedarikci_parti_no' }, ikincil: 'p.id', varsayilan: { sutun: 'p.kayit_zamani', yon: 'azalan' },
};
export async function partiSay(db: Db, s: PartiSuzgeci): Promise<number> {
  const f = partiSuzgeci(s);
  return (await db.tek<{ toplam: number }>(`SELECT count(*)::int AS toplam ${f.sql}`, f.p))?.toplam ?? 0;
}
export function partiler(db: Db, s: PartiSuzgeci, sira: SiralamaIstegi<'kayitZamani' | 'partiNo'>, d: Dilim): Promise<PartiHam[]> {
  const f = partiSuzgeci(s);
  return db.sorgu(`${PARTI_SECIMI} ${f.sql} ORDER BY ${siralamaSql(PARTI_SIRALAMASI, sira)} LIMIT $3 OFFSET $4`, [...f.p, d.sinir, d.atla]);
}

// ---- Hareket -----------------------------------------------------------------------------------------------------------------
export interface HareketYeni {
  tur: HareketHam['tur']; malzemeId: number; partiId: number | null; partiSecimi: string | null; kaynakKonumId: number | null; hedefKonumId: number | null;
  miktar: string; onayliEksi: boolean; girisKaynagi: string | null; cikisNedeni: string | null; uretimEmriId: number | null; geriAlinanId: number | null;
  kisiId: number; aciklama: string | null; kaynakStatuId: number | null; hedefStatuId: number | null;
  kaynakKaliteDurumu: KaliteDurumu | null; hedefKaliteDurumu: KaliteDurumu | null; isEmriId: number | null;
  // 4298: firmadan firmaya doğrudan giden parçanın TMI girişi ve sonraki firmaya çıkışı.
  dogrudanSevk?: boolean;
  // 4531 D3c2: SmartES açılış devri malzeme fişine (Logo) bağlanmaz: Logo'da karşılığı olmayan maliyetsiz giriştir.
  malzemeFissiz?: boolean;
  // 4760: devreye almanın hareketi emrin olağan fişine değil o devreye almanın kendi fişine bağlanır.
  devreye?: { almaId: number; tur: DevreyeFisiTuru };
  // 4620 D2: aynı konumda parti değişimi (lot devri); hedef bakiyenin partisi. Boşsa hedef de partiId'dir.
  hedefPartiId?: number | null;
  // 5247: parça hareketin işinin değil bu işindir (hatalı kolun, üstünün adıyla yazılan reddi kalkınca).
  payKendi?: number;
  // 5247: lot başka işe bağlanıyor; parça kimin olursa olsun yeni işe geçer.
  payBagla?: true;
}
// Her hareket tek yerden yazılır: aynı işlemde hareket fişine (1385 a; fişsiz hareketi veritabanı reddeder) ve Logo'ya giden türdeyse
// malzeme fişine (kart #492) bağlanır.
export const hareketYaz = async (db: Db, h: HareketYeni): Promise<number> => {
  await hareketOncesiPay(db, h);
  const id = await hareketSatiriYaz(db, h);
  await hareketFisineBagla(db, id, h);
  await malzemeFisineBagla(db, id, h);
  await hareketSonrasiPay(db, id, h);
  return id;
};
// Akış adı işlem boyunca geçerli ayardır (set_config yerel): başka modülün çağırdığı stok yazıcısı onu `akistan` ile koyar.
const AKIS_AYARI = 'tmiv2.stok_akis';
export async function akisAyarla(db: Db, akis: string): Promise<void> { await db.sorgu("SELECT set_config($1, $2, true)", [AKIS_AYARI, akis]); }
export const akisOku = async (db: Db): Promise<string> =>
  (await db.tek<{ akis: string }>("SELECT COALESCE(current_setting($1, true), '') AS akis", [AKIS_AYARI]))!.akis;
// Komut (işlem) ve akış başına, tür grubu başına tek fiş. Fiş değişmez; ikinci hareket var olan fişe satır olarak eklenir.
async function hareketFisineBagla(db: Db, hareketId: number, h: HareketYeni): Promise<void> {
  await db.sorgu(
    `WITH a AS (SELECT NULLIF(current_setting('${AKIS_AYARI}', true), '') AS akis),
       y AS (INSERT INTO stok_hareket_fisi (tur, islem_kimligi, kisi_id, akis) SELECT $1, pg_current_xact_id(), $2, a.akis FROM a
             ON CONFLICT (islem_kimligi, tur, (COALESCE(akis, ''))) WHERE islem_kimligi IS NOT NULL DO NOTHING RETURNING id)
     INSERT INTO stok_hareket_fisi_satiri (hareket_id, fis_id)
     SELECT $3, COALESCE((SELECT id FROM y), (SELECT f.id FROM stok_hareket_fisi f, a
                                               WHERE f.islem_kimligi = pg_current_xact_id() AND f.tur = $1 AND f.akis IS NOT DISTINCT FROM a.akis))`,
    [hareketFisiTuru(h.tur), h.kisiId, hareketId]);
}
const hareketSatiriYaz = async (db: Db, h: HareketYeni): Promise<number> => (await db.tek<{ id: number }>(
  `INSERT INTO stok_hareketi (tur, malzeme_id, parti_id, parti_secimi, kaynak_konum_id, hedef_konum_id, miktar, onayli_eksi, eksi_onay_kaynagi,
     giris_kaynagi, cikis_nedeni, uretim_emri_id, geri_alinan_id, kisi_id, aciklama, kaynak_statu_id, hedef_statu_id, kaynak_kalite_durumu, hedef_kalite_durumu, is_emri_id,
     dogrudan_sevk, hedef_parti_id)
   VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CASE WHEN $8 THEN 'kisi' END, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21) RETURNING id`,
  [h.tur, h.malzemeId, h.partiId, h.partiSecimi, h.kaynakKonumId, h.hedefKonumId, h.miktar, h.onayliEksi, h.girisKaynagi, h.cikisNedeni, h.uretimEmriId, h.geriAlinanId, h.kisiId, h.aciklama,
    h.kaynakStatuId, h.hedefStatuId, h.kaynakKaliteDurumu, h.hedefKaliteDurumu, h.isEmriId, h.dogrudanSevk === true, h.hedefPartiId ?? null],
))!.id;
export const hareketBul = (db: Db, id: number): Promise<HareketHam | null> => db.tek(`${HAREKET_SECIMI} ${HAREKET_BAGLARI} WHERE h.id = $1`, [id]);
export const hareketleriBul = (db: Db, idler: readonly number[]): Promise<HareketHam[]> => (
  idler.length === 0 ? Promise.resolve([]) : db.sorgu(`${HAREKET_SECIMI} ${HAREKET_BAGLARI} WHERE h.id = ANY($1::bigint[]) ORDER BY h.id`, [idler]));
// 4298: hareket doğrudan sevk komutunun parçası mı: kendisi ya da aynı işlemin (hareket fişinin işlem kimliği) bir hareketi işaretli.
// Dönüşü statü ya da kart çeviren fasonda giriş, çevirme ve sarf satırları da aynı işlemdedir.
export const dogrudanSevkMi = async (db: Db, id: number): Promise<boolean> =>
  (await db.tek<{ d: boolean }>(
    `SELECT h.dogrudan_sevk OR EXISTS (
       SELECT 1 FROM stok_hareket_fisi_satiri hs JOIN stok_hareket_fisi f ON f.id = hs.fis_id
         JOIN stok_hareket_fisi f2 ON f2.islem_kimligi = f.islem_kimligi JOIN stok_hareket_fisi_satiri hs2 ON hs2.fis_id = f2.id
         JOIN stok_hareketi h2 ON h2.id = hs2.hareket_id
        WHERE hs.hareket_id = h.id AND f.islem_kimligi IS NOT NULL AND h2.dogrudan_sevk) AS d
       FROM stok_hareketi h WHERE h.id = $1`, [id]))?.d === true;
export interface HareketSuzgeci {
  malzemeId?: number | undefined; konumId?: number | undefined; partiId?: number | undefined; tur?: string | undefined;
  uretimEmriId?: number | undefined; baslangic?: string | undefined; bitis?: string | undefined; metin?: string | undefined;
  kaynak?: 'mal_kabul' | 'uretim' | 'baslangic' | undefined;
  // 4600: Yapılanlar görünümü; satırın işi bu listeden biri.
  isler?: readonly YapilanIs[] | undefined;
  // Metnin ad ya da stok kodunda geçtiği kartlar; malzeme tablosu malzemeler modülünündür, servis disari.ts ile bulup verir.
  metinMalzemeleri?: readonly number[] | undefined;
}
// 3129: hareket başlangıç stoğu belgesinin satırıdır ya da onun geri alınmasıdır.
const BASLANGIC_HAREKETI = `EXISTS (SELECT 1 FROM stok_mal_kabul_satiri s JOIN stok_mal_kabul m ON m.id = s.mal_kabul_id
              WHERE m.tur = 'baslangic' AND s.hareket_id IN (h.id, h.geri_alinan_id))`;
const hareketSuzgeci = (s: HareketSuzgeci) => ({
  sql: `${HAREKET_BAGLARI} WHERE ($1::int IS NULL OR h.malzeme_id = $1) AND ($2::int IS NULL OR h.kaynak_konum_id = $2 OR h.hedef_konum_id = $2)
        AND ($3::bigint IS NULL OR h.parti_id = $3 OR h.hedef_parti_id = $3) AND ($4::text IS NULL OR h.tur = $4) AND ($5::int IS NULL OR h.uretim_emri_id = $5)
        AND ($6::timestamptz IS NULL OR h.zaman >= $6) AND ($7::timestamptz IS NULL OR h.zaman < $7)
        AND ($8::text IS NULL OR ${S('h.aciklama')} LIKE $8 OR ${S('kk.kod')} LIKE $8 OR ${S('hk.kod')} LIKE $8
          OR ${S('p.lot_no')} LIKE $8 OR ${S('p.tedarikci_parti_no')} LIKE $8 OR ${S('p.dokum_no')} LIKE $8
          OR ${S('(SELECT f.no FROM stok_hareket_fisi f WHERE f.id = hs.fis_id)')} = $9 OR h.malzeme_id = ANY($10::int[]))
        AND ($11::text IS NULL OR CASE $11
              WHEN 'uretim' THEN h.giris_kaynagi = 'uretim'
              WHEN 'mal_kabul' THEN h.giris_kaynagi = 'mal_kabul' AND NOT ${BASLANGIC_HAREKETI}
              ELSE ${BASLANGIC_HAREKETI} END)
        AND ($12::text[] IS NULL OR ${YAPILAN_IS_SQL} = ANY($12::text[]))`,
  p: [s.malzemeId ?? null, s.konumId ?? null, s.partiId ?? null, s.tur ?? null, s.uretimEmriId ?? null, s.baslangic ?? null, s.bitis ?? null,
    icinde(s.metin), s.metin == null ? null : aramaSade(s.metin), s.metin == null ? null : [...(s.metinMalzemeleri ?? [])], s.kaynak ?? null,
    s.isler === undefined ? null : [...s.isler]],
});
export const suzgecVarMi = (s: HareketSuzgeci): boolean => Object.values(s).some((v) => v !== undefined);
export const HAREKET_SIRALAMASI: SiralamaTanimi<'zaman'> = { sutunlar: { zaman: 'h.zaman' }, ikincil: 'h.id', varsayilan: { sutun: 'h.zaman', yon: 'azalan' } };
export async function hareketSay(db: Db, s: HareketSuzgeci): Promise<number> {
  const f = hareketSuzgeci(s);
  return (await db.tek<{ toplam: number }>(`SELECT count(*)::int AS toplam ${f.sql}`, f.p))?.toplam ?? 0;
}
export function hareketler(db: Db, s: HareketSuzgeci, sira: SiralamaIstegi<'zaman'>, d: Dilim): Promise<HareketHam[]> {
  const f = hareketSuzgeci(s);
  return db.sorgu(`${HAREKET_SECIMI} ${f.sql} ORDER BY ${siralamaSql(HAREKET_SIRALAMASI, sira)} LIMIT $13 OFFSET $14`, [...f.p, d.sinir, d.atla]);
}

// ---- Son kullanma tarihi (2099-2 c) -------------------------------------------------------------------------------
// Lot başına tek tarih; satır yoksa null.
export const partiSonKullanma = async (db: Db, partiId: number): Promise<string | null> =>
  (await db.tek<{ t: string }>('SELECT son_kullanma AS t FROM stok_parti_son_kullanma WHERE parti_id = $1', [partiId]))?.t ?? null;
export const partiSonKullanmaKilitle = (db: Db, partiId: number): Promise<{ sonKullanma: string; surum: number } | null> =>
  db.tek('SELECT son_kullanma AS "sonKullanma", surum FROM stok_parti_son_kullanma WHERE parti_id = $1 FOR UPDATE', [partiId]);
// Var olan tarih değişmez (çakışmada satır dönmez); farklı tarih sktGirisEngeli ile önceden reddedilir.
export const partiSonKullanmaYaz = async (db: Db, a: { partiId: number; sonKullanma: string; kisiId: number }): Promise<void> => {
  await db.sorgu('INSERT INTO stok_parti_son_kullanma (parti_id, son_kullanma, kisi_id) VALUES ($1, $2, $3) ON CONFLICT (parti_id) DO NOTHING',
    [a.partiId, a.sonKullanma, a.kisiId]);
};
// Düzeltme sürümle yazılır; eski ve yeni değer değişiklik defterine tetikle düşer.
export const partiSonKullanmaDuzelt = async (db: Db, a: { partiId: number; sonKullanma: string; kisiId: number; surum: number }): Promise<boolean> =>
  (await db.tek<{ parti_id: number }>(
    `UPDATE stok_parti_son_kullanma SET son_kullanma = $2, kisi_id = $3, guncelleme = now(), surum = surum + 1
      WHERE parti_id = $1 AND surum = $4 RETURNING parti_id`, [a.partiId, a.sonKullanma, a.kisiId, a.surum])) !== null;
// Partinin malzemesi (düzeltmede kartın takipli olduğu denetlenir).
export const partiMalzemesi = async (db: Db, partiId: number): Promise<number | null> =>
  (await db.tek<{ m: number }>('SELECT malzeme_id AS m FROM stok_parti WHERE id = $1', [partiId]))?.m ?? null;
// Tür listesi (2099-6 a): kartların en yakın SKT'si ve geçmiş SKT'li serbest miktarı. Bakiyesi olmayan kart satır vermez.
export const kartSktOzetleri = (db: Db, idler: readonly number[], bugun: string): Promise<{ malzemeId: number; enYakin: string | null; gecmisMiktar: string }[]> =>
  db.sorgu(
    `SELECT b.malzeme_id AS "malzemeId", min(sk.son_kullanma) FILTER (WHERE b.miktar > 0) AS "enYakin",
            COALESCE(sum(b.miktar) FILTER (WHERE b.miktar > 0 AND sk.son_kullanma < $2::date), 0)::text AS "gecmisMiktar"
       FROM stok_bakiye b LEFT JOIN stok_parti_son_kullanma sk ON sk.parti_id = b.parti_id
      WHERE b.malzeme_id = ANY($1::int[]) GROUP BY b.malzeme_id`, [idler, bugun]);
// Düzeltmeyle yazılan doğru hareket, ters çevrilenin yerine geçer: verilen hareketlerin düzeltme zincirindeki ilk hareketi. Aralarında yazılı bağ
// yoktur; ters ve doğru hareket aynı işlemde, bu yüzden aynı zamanla yazılır.
export const ilkHareket = async (db: Db, idler: readonly number[]): Promise<number> =>
  (await db.tek<{ ilk: number }>(
    `WITH RECURSIVE zincir (id) AS (
       SELECT unnest($1::bigint[])
        UNION SELECT t.geri_alinan_id FROM zincir z JOIN stok_hareketi y ON y.id = z.id AND y.geri_alinan_id IS NULL
          JOIN stok_hareketi t ON t.malzeme_id = y.malzeme_id AND t.parti_id IS NOT DISTINCT FROM y.parti_id AND t.zaman = y.zaman AND t.geri_alinan_id IS NOT NULL)
     SELECT min(id) AS ilk FROM zincir`, [idler]))!.ilk;
// Lota dışarıdan giren net miktar: girişler ve sayım fazlası, geri alınanlar düşülerek.
export const lotaGiren = async (db: Db, malzemeId: number, partiId: number): Promise<string> =>
  (await db.tek<{ miktar: string }>(
    `SELECT COALESCE(sum(h.miktar), 0)::text AS miktar FROM stok_hareketi h
      WHERE h.malzeme_id = $1 AND h.parti_id = $2 AND h.tur IN ('giris', 'sayim_fazla') AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)`, [malzemeId, partiId]))!.miktar;
// Lotun ya da ondan ayrılan lotların, bu hareketten sonra yazılmış ve geri alınmamış üretim hareketi var mı.
export const uretimeGirmisMi = async (db: Db, partiId: number, sonra: number): Promise<boolean> => (await db.tek<{ var: boolean }>(
  `WITH RECURSIVE aile (parti_id) AS (
     SELECT $1::bigint
      UNION SELECT h.hedef_parti_id FROM aile a JOIN stok_hareketi h ON h.parti_id = a.parti_id AND h.id > $2 AND h.hedef_parti_id IS NOT NULL)
   SELECT EXISTS (SELECT 1 FROM stok_hareketi h WHERE h.parti_id IN (SELECT parti_id FROM aile) AND h.id > $2 AND h.uretim_emri_id IS NOT NULL AND h.geri_alinan_id IS NULL
     AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)) AS var`, [partiId, sonra]))!.var;
// Lotun ve verilen hareketten sonra ondan ayrılan lotların serbest olmayan parçaya dokunan hareketleri (lotsuz stokta yalnız o yerdekiler).
// Olmayan ucun kalitesi null'dur; kalitesi yazılmamış uç serbesttir.
export const kaliteHareketleri = (db: Db, x: { malzemeId: number; partiId: number | null; konumId: number }, sonra: number):
  Promise<{ id: number; geriAlinanId: number | null; miktar: string; kaynak: KaliteDurumu | null; hedef: KaliteDurumu | null }[]> =>
  db.sorgu(
    `WITH RECURSIVE aile (parti_id) AS (
       SELECT $2::bigint WHERE $2::bigint IS NOT NULL
        UNION SELECT h.hedef_parti_id FROM aile a JOIN stok_hareketi h ON h.parti_id = a.parti_id AND h.id > $4 AND h.hedef_parti_id IS NOT NULL)
     SELECT h.id, h.geri_alinan_id AS "geriAlinanId", h.miktar::text AS miktar, CASE WHEN h.kaynak_konum_id IS NOT NULL THEN COALESCE(h.kaynak_kalite_durumu, 'serbest') END AS kaynak,
            CASE WHEN h.hedef_konum_id IS NOT NULL THEN COALESCE(h.hedef_kalite_durumu, 'serbest') END AS hedef
       FROM stok_hareketi h
      WHERE h.malzeme_id = $1 AND (h.kaynak_kalite_durumu <> 'serbest' OR h.hedef_kalite_durumu <> 'serbest')
        AND CASE WHEN $2::bigint IS NULL THEN h.parti_id IS NULL AND $3::bigint IN (h.kaynak_konum_id, h.hedef_konum_id)
                 ELSE h.parti_id IN (SELECT parti_id FROM aile) OR h.hedef_parti_id IN (SELECT parti_id FROM aile) END
      ORDER BY h.id`, [x.malzemeId, x.partiId, x.konumId, sonra]);
