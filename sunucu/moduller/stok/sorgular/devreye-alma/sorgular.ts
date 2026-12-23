import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import { devreyeFisiSql } from '../ortak/sorgular.ts';
import { SMARTES_DEVRI } from '../smartes-devri/sorgular.ts';

// 4760: SmartES'te ilerlemiş emrin devreye almasının stok okumaları.
const GERI_ALINMAMIS = 'NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)';

// Adımın önü için yazılmış, geri alınmamış devir: bu malzeme ve statüye girenler (alımda kendiliğinden, eski onarımla, devreye almayla) eksi
// devreye almanın bu adımın önünden düştüğü fazla. Fazla başka yerdeki parçadan alınmış olabilir (firmadan dönen), bu yüzden adımla aranır.
export const yazilmisDevir = async (db: Db, g: { uretimEmriId: number; malzemeId: number; statuId: number | null; isEmriId: number }): Promise<string> =>
  (await db.tek<{ m: string }>(
    `SELECT COALESCE(sum(CASE WHEN h.tur = 'giris' THEN h.miktar ELSE -h.miktar END), 0)::text AS m FROM stok_hareketi h
      WHERE h.uretim_emri_id = $1 AND ${GERI_ALINMAMIS} AND (
        (h.tur = 'giris' AND h.giris_kaynagi = 'uretim' AND h.malzeme_id = $2 AND h.hedef_statu_id IS NOT DISTINCT FROM $3::int
          AND (h.aciklama LIKE '${SMARTES_DEVRI}%' OR ${devreyeFisiSql('h', 'devreye_ara')}))
        OR (h.tur = 'cikis' AND h.is_emri_id = $4 AND ${devreyeFisiSql('h', 'devreye_ara')}))`, [g.uretimEmriId, g.malzemeId, g.statuId, g.isEmriId]))!.m;

// Emrin bu statüdeki parçası, nerede olursa olsun (istasyon, fason firma, yolda, kabul): statüye giren eksi çıkan. Yer değiştiren hareket
// neti değiştirmez. Emirsiz yazılmış hareket (Stok Merkezi) yalnız emrin kendi partisindeyse sayılır.
export const emrinStatuNeti = async (db: Db, g: { uretimEmriId: number; malzemeId: number; statuId: number | null }): Promise<string> =>
  (await db.tek<{ m: string }>(
    `SELECT COALESCE(sum(CASE WHEN h.hedef_konum_id IS NOT NULL AND h.hedef_statu_id IS NOT DISTINCT FROM $3::int THEN h.miktar ELSE 0 END
                       - CASE WHEN h.kaynak_konum_id IS NOT NULL AND h.kaynak_statu_id IS NOT DISTINCT FROM $3::int THEN h.miktar ELSE 0 END), 0)::text AS m
       FROM stok_hareketi h LEFT JOIN stok_parti p ON p.id = h.parti_id
      WHERE h.malzeme_id = $2 AND (h.uretim_emri_id = $1 OR (h.uretim_emri_id IS NULL AND p.uretim_emri_id = $1))`, [g.uretimEmriId, g.malzemeId, g.statuId]))!.m;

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
