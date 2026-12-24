import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { CikisNedeni, DevreyeFisiTuru, HareketTuru, MalzemeFisiTuru } from '#paylasilan/sozlesme/stok.ts';
import { devreyeFisiSql } from '../ortak/sorgular.ts';
import { SMARTES_DEVRI } from '../smartes-devri/sorgular.ts';
import { ARTAN_DEVRI_AKISI_SQL, URETIM_SAYIMI } from '../uretim/sorgular.ts';

// 4760: SmartES'te ilerlemiş emrin devreye almasının stok okumaları.
const GERI_ALINMAMIS = 'NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)';

// Düzeltilmiş satır karara bağlanan miktarıyla sayılır: kişi az girdiğini söylediyse eksik kalan yeniden önerilmez.
const KARAR_MIKTARI = 'COALESCE((SELECT a.miktar FROM stok_devreye_duzeltmesi d JOIN stok_hareketi a ON a.id = d.asil_hareket_id WHERE d.yeni_hareket_id = h.id), h.miktar)';
// Adımın önü için yazılmış, geri alınmamış devir: bu malzeme ve statüye girenler (alımda kendiliğinden, eski onarımla, devreye almayla) eksi
// devreye almanın bu adımın önünden düştüğü fazla. Fazla başka yerdeki parçadan alınmış olabilir (firmadan dönen), bu yüzden adımla aranır.
export const yazilmisDevir = async (db: Db, g: { uretimEmriId: number; malzemeId: number; statuId: number | null; isEmriId: number }): Promise<string> =>
  (await db.tek<{ m: string }>(
    `SELECT COALESCE(sum(CASE WHEN h.tur = 'giris' THEN ${KARAR_MIKTARI} ELSE -${KARAR_MIKTARI} END), 0)::text AS m FROM stok_hareketi h
      WHERE h.uretim_emri_id = $1 AND ${GERI_ALINMAMIS} AND (
        (h.tur = 'giris' AND h.giris_kaynagi = 'uretim' AND h.malzeme_id = $2 AND h.hedef_statu_id IS NOT DISTINCT FROM $3::int
          AND (h.aciklama LIKE '${SMARTES_DEVRI}%' OR ${devreyeFisiSql('h', 'devreye_ara')}))
        OR (h.tur = 'cikis' AND h.is_emri_id = $4 AND ${devreyeFisiSql('h', 'devreye_ara')}))`, [g.uretimEmriId, g.malzemeId, g.statuId, g.isEmriId]))!.m;

// Emrin bu statüdeki parçası, nerede olursa olsun (istasyon, fason firma, yolda, kabul): statüye giren eksi çıkan. Yer değiştiren hareket
// neti değiştirmez. Emirsiz yazılmış hareket (Stok Merkezi) yalnız emrin kendi partisindeyse sayılır. Onayla başka işe geçen artan parça (4985)
// hareketsizdir, ayrıca eklenir; lotuyla geçende lotun taşınması iki uçta da yeni işin adını taşır, eski işin payı yalnız partiden okunur.
export const emrinStatuNeti = async (db: Db, g: { uretimEmriId: number; malzemeId: number; statuId: number | null }): Promise<string> =>
  (await db.tek<{ m: string }>(
    `SELECT (COALESCE((SELECT sum(CASE WHEN h.hedef_konum_id IS NOT NULL AND h.hedef_statu_id IS NOT DISTINCT FROM $3::int THEN h.miktar ELSE 0 END
                                - CASE WHEN h.kaynak_konum_id IS NOT NULL AND h.kaynak_statu_id IS NOT DISTINCT FROM $3::int THEN h.miktar ELSE 0 END)
                         FROM stok_hareketi h LEFT JOIN stok_parti p ON p.id = h.parti_id
                        WHERE h.malzeme_id = $2 AND (h.uretim_emri_id = $1 OR (h.uretim_emri_id IS NULL AND p.uretim_emri_id = $1))), 0)
           + COALESCE((SELECT sum(d.m) FROM ${ARTAN_DEVRI_AKISI_SQL} d WHERE d.malzeme = $2 AND d.emir = $1 AND d.statu = $3::int), 0)
           + COALESCE((SELECT sum(CASE WHEN q.uretim_emri_id = $1 THEN h.miktar ELSE -h.miktar END)
                         FROM stok_uretim_lotu_soyu y JOIN stok_parti p ON p.refakat_partisi_id = y.ust_refakat_partisi_id JOIN stok_parti q ON q.refakat_partisi_id = y.alt_refakat_partisi_id
                         JOIN stok_hareketi h ON h.parti_id = p.id AND h.hedef_parti_id = q.id
                        WHERE y.tur = 'devir' AND h.malzeme_id = $2 AND h.hedef_statu_id = $3::int AND h.kaynak_statu_id = $3::int
                          AND (p.uretim_emri_id = $1) <> (q.uretim_emri_id = $1) AND ${GERI_ALINMAMIS}), 0))::text AS m`, [g.uretimEmriId, g.malzemeId, g.statuId]))!.m;

// Emrin ürününün depoya sayım dışı yolla girmiş, geri alınmamış miktarı: elle giriş, doğrudan sevkin girişi, açılış devri. Canlı sayımın
// girişi kendi sayımının karşılığıdır, devreye almanınki karara bağlanan adettedir; ikisi de burada sayılmaz.
export const sayimDisiUrunGirisi = async (db: Db, g: { uretimEmriId: number; malzemeId: number }): Promise<string> =>
  (await db.tek<{ m: string }>(
    `SELECT COALESCE(sum(h.miktar), 0)::text AS m FROM stok_hareketi h
      WHERE h.uretim_emri_id = $1 AND h.malzeme_id = $2 AND h.tur = 'giris' AND h.giris_kaynagi = 'uretim' AND h.hedef_statu_id IS NULL AND ${GERI_ALINMAMIS}
        AND (h.aciklama IS NULL OR h.aciklama NOT LIKE '${URETIM_SAYIMI}%') AND NOT ${devreyeFisiSql('h')}`, [g.uretimEmriId, g.malzemeId]))!.m;

// Emirlerin ürününün depoya girmiş, geri alınmamış miktarı; sayımla, elle ya da devreye almayla.
export const emirlerinUrunGirisi = async (db: Db, emirIdleri: readonly number[], malzemeId: number): Promise<string> =>
  (emirIdleri.length === 0 ? '0' : (await db.tek<{ m: string }>(
    `SELECT COALESCE(sum(h.miktar), 0)::text AS m FROM stok_hareketi h
      WHERE h.uretim_emri_id = ANY($1::int[]) AND h.malzeme_id = $2 AND h.tur = 'giris' AND h.giris_kaynagi = 'uretim' AND h.hedef_statu_id IS NULL AND ${GERI_ALINMAMIS}`,
    [[...emirIdleri], malzemeId]))!.m);

// ---- Geri alma ---------------------------------------------------------------------------------------------------------------------
export const devreyeRezerveDususuYaz = (db: Db, hareketId: number, miktar: string): Promise<unknown> =>
  db.sorgu('INSERT INTO stok_devreye_rezerve_dususu (hareket_id, miktar) VALUES ($1, $2)', [hareketId, miktar]);

export interface DevreyeHareketi {
  id: number; tur: 'giris' | 'cikis'; malzemeId: number; partiId: number | null; statuId: number | null; konumId: number; konum: string; miktar: string;
  // null: çıkışta ayrılandan ne düştüğü yazılmamış.
  rezerve: string | null;
}
// Devreye almanın geri alınmamış hareketleri, yeniden eskiye.
export const devreyeHareketleri = (db: Db, devreyeAlmaId: number): Promise<DevreyeHareketi[]> => db.sorgu(
  `SELECT h.id::float8 AS id, h.tur, h.malzeme_id AS "malzemeId", h.parti_id::int AS "partiId", COALESCE(h.hedef_statu_id, h.kaynak_statu_id) AS "statuId",
          k.id AS "konumId", COALESCE(k.ad, k.kod) AS konum, h.miktar::text AS miktar, r.miktar::text AS rezerve
     FROM stok_malzeme_fisi f JOIN stok_malzeme_fisi_hareketi l ON l.fis_id = f.id JOIN stok_hareketi h ON h.id = l.hareket_id
     JOIN stok_konum k ON k.id = COALESCE(h.hedef_konum_id, h.kaynak_konum_id) LEFT JOIN stok_devreye_rezerve_dususu r ON r.hareket_id = h.id
    WHERE f.devreye_alma_id = $1 AND h.tur <> 'geri_alma' AND ${GERI_ALINMAMIS} ORDER BY h.id DESC`, [devreyeAlmaId]);

export const yerdekiMiktar = async (db: Db, h: DevreyeHareketi): Promise<string> => (await db.tek<{ m: string }>(
  `SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND parti_id IS NOT DISTINCT FROM $3
      AND statu_id IS NOT DISTINCT FROM $4 AND kalite_durumu = 'serbest'`, [h.malzemeId, h.konumId, h.partiId, h.statuId]))!.m;

// Yerden parçayı çıkaran, geri alınmamış son hareket: kişi önce onu geri alır.
export interface SonCikis { tur: HareketTuru; cikisNedeni: CikisNedeni | null; zaman: string; miktar: string; aciklama: string | null; fisId: number | null; fisTuru: MalzemeFisiTuru | DevreyeFisiTuru | null }
export const yerdenSonCikis = (db: Db, h: DevreyeHareketi): Promise<SonCikis | null> => db.tek(
  `SELECT h.tur, h.cikis_nedeni AS "cikisNedeni", ${zamanMetni('h.zaman')} AS zaman, h.miktar::text AS miktar, h.aciklama, f.id AS "fisId", f.tur AS "fisTuru"
     FROM stok_hareketi h LEFT JOIN stok_malzeme_fisi_hareketi l ON l.hareket_id = h.id LEFT JOIN stok_malzeme_fisi f ON f.id = l.fis_id
    WHERE h.id > $1 AND h.malzeme_id = $2 AND h.kaynak_konum_id = $3 AND h.parti_id IS NOT DISTINCT FROM $4 AND h.kaynak_statu_id IS NOT DISTINCT FROM $5
      AND h.tur <> 'geri_alma' AND ${GERI_ALINMAMIS} ORDER BY h.id DESC LIMIT 1`, [h.id, h.malzemeId, h.konumId, h.partiId, h.statuId]);

// ---- Düzeltme (D4) -----------------------------------------------------------------------------------------------------------------
// asil: devreye almanın yazdığı ilk hareket; düzeltilmemiş satırda kendisi.
export interface DuzeltilecekHareket {
  id: number; tur: 'giris' | 'cikis'; fisId: number; fisTuru: DevreyeFisiTuru; devreyeAlmaId: number; uretimEmriId: number; isEmriId: number | null; malzemeId: number; partiId: number | null;
  statuId: number | null; konumId: number; konum: string; miktar: string; cikisNedeni: CikisNedeni | null; aciklama: string | null; rezerve: string | null; asilId: number; asilMiktar: string; geriAlindi: boolean;
  zaman: string; asilZaman: string;
}
export const duzeltilecekHareket = (db: Db, id: number): Promise<DuzeltilecekHareket | null> => db.tek(
  `SELECT h.id::float8 AS id, h.tur, f.id AS "fisId", f.tur AS "fisTuru", f.devreye_alma_id AS "devreyeAlmaId", h.uretim_emri_id AS "uretimEmriId", h.is_emri_id AS "isEmriId", h.malzeme_id AS "malzemeId",
          h.parti_id::int AS "partiId", COALESCE(h.hedef_statu_id, h.kaynak_statu_id) AS "statuId", k.id AS "konumId", COALESCE(k.ad, k.kod) AS konum, h.miktar::text AS miktar,
          h.cikis_nedeni AS "cikisNedeni", h.aciklama, r.miktar::text AS rezerve, a.id::float8 AS "asilId", a.miktar::text AS "asilMiktar", NOT ${GERI_ALINMAMIS} AS "geriAlindi",
          ${zamanMetni('h.zaman')} AS zaman, ${zamanMetni('a.zaman')} AS "asilZaman"
     FROM stok_hareketi h JOIN stok_malzeme_fisi_hareketi l ON l.hareket_id = h.id JOIN stok_malzeme_fisi f ON f.id = l.fis_id
     JOIN stok_konum k ON k.id = COALESCE(h.hedef_konum_id, h.kaynak_konum_id) LEFT JOIN stok_devreye_rezerve_dususu r ON r.hareket_id = h.id
     LEFT JOIN stok_devreye_duzeltmesi d ON d.yeni_hareket_id = h.id JOIN stok_hareketi a ON a.id = COALESCE(d.asil_hareket_id, h.id)
    WHERE h.id = $1 AND f.devreye_alma_id IS NOT NULL AND h.tur <> 'geri_alma'`, [id]);
export const devreyeDuzeltmesiYaz = (db: Db, g: { eskiHareketId: number; yeniHareketId: number; asilHareketId: number; gerekce: string; kisiId: number }): Promise<unknown> =>
  db.sorgu('INSERT INTO stok_devreye_duzeltmesi (eski_hareket_id, yeni_hareket_id, asil_hareket_id, gerekce, kisi_id) VALUES ($1, $2, $3, $4, $5)',
    [g.eskiHareketId, g.yeniHareketId, g.asilHareketId, g.gerekce, g.kisiId]);

// Malzemenin son sayımı (fark hareketi ya da stoklu gözünün sayıldı işareti) ve son açılış girişi: kişi, geçmiş hammaddenin depoda hâlâ
// görünüp görünmediğine bununla karar verir.
export const malzemeSayimTarihleri = async (db: Db, malzemeIdleri: readonly number[]): Promise<Map<number, { sonSayim: string | null; acilisGirisi: string | null }>> => {
  if (malzemeIdleri.length === 0) return new Map();
  const r = await db.sorgu<{ id: number; sonSayim: string | null; acilisGirisi: string | null }>(
    `SELECT m.id, ${zamanMetni('s.sayim')} AS "sonSayim", ${zamanMetni('a.acilis')} AS "acilisGirisi" FROM unnest($1::int[]) AS m(id)
       CROSS JOIN LATERAL (SELECT GREATEST(
         (SELECT max(h.zaman) FROM stok_hareketi h WHERE h.malzeme_id = m.id AND h.tur IN ('sayim_fazla', 'sayim_eksik')),
         (SELECT max(k.son_sayim) FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id = m.id AND b.miktar > 0)) AS sayim) s
       CROSS JOIN LATERAL (SELECT max(h.zaman) AS acilis FROM stok_acilis_satiri x JOIN stok_hareketi h ON h.id = x.hareket_id
         WHERE x.malzeme_id = m.id AND x.iptal_hareket_id IS NULL) a`, [[...new Set(malzemeIdleri)]]);
  return new Map(r.map((x) => [x.id, { sonSayim: x.sonSayim, acilisGirisi: x.acilisGirisi }]));
};

export const konumPartiEtiketleri = async (db: Db, konumlar: readonly number[], partiler: readonly number[]):
Promise<{ konumlar: Map<number, string>; partiler: Map<number, { lotNo: string | null; sonKullanma: string | null }> }> => {
  const k = konumlar.length === 0 ? [] : await db.sorgu<{ id: number; ad: string }>('SELECT id, COALESCE(ad, kod) AS ad FROM stok_konum WHERE id = ANY($1::int[])', [[...new Set(konumlar)]]);
  const p = partiler.length === 0 ? [] : await db.sorgu<{ id: number; lotNo: string | null; sonKullanma: string | null }>(
    `SELECT p.id::int AS id, p.lot_no AS "lotNo", x.son_kullanma AS "sonKullanma" FROM stok_parti p LEFT JOIN stok_parti_son_kullanma x ON x.parti_id = p.id
      WHERE p.id = ANY($1::bigint[])`, [[...new Set(partiler)]]);
  return { konumlar: new Map(k.map((x) => [x.id, x.ad])), partiler: new Map(p.map((x) => [x.id, { lotNo: x.lotNo, sonKullanma: x.sonKullanma }])) };
};
