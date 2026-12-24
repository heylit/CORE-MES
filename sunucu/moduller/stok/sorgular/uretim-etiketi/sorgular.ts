import type { Db } from '#cekirdek/db.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';

// 4570: teslimsiz üretim etiketi. Satır anahtarı sepet satırınınkidir (konum, malzeme, parti, statü, emir); bir etiketin açık payı
// miktarından yalnız yolda ya da teslim edilmiş teslime bağlanan düşülerek bulunur (red ve iptal bağı silinmez, sayılmaz).
export interface UretimEtiketiAnahtari { konumId: number; malzemeId: number; partiId: number | null; statuId: number | null; uretimEmriId: number }
export interface UretimEtiketiHam extends UretimEtiketiAnahtari {
  id: number; no: string; cikisOpNo: number; hedefOpNo: number; hedefAd: string | null; fason: boolean; miktar: string; kisiId: number; zaman: string;
}
export interface AcikEtiketPayi extends UretimEtiketiAnahtari { etiketId: number; acik: string }

const SECIM = `SELECT e.id, e.no, e.konum_id AS "konumId", e.malzeme_id AS "malzemeId", e.parti_id::int AS "partiId", e.statu_id AS "statuId",
  e.uretim_emri_id AS "uretimEmriId", e.cikis_op_no AS "cikisOpNo", e.hedef_op_no AS "hedefOpNo", e.hedef_ad AS "hedefAd", e.fason,
  e.miktar::text AS miktar, e.kisi_id AS "kisiId", ${zamanMetni('e.zaman')} AS zaman FROM stok_uretim_etiketi e`;
const ANAHTAR = `e.konum_id = $1 AND e.malzeme_id = $2 AND e.parti_id IS NOT DISTINCT FROM $3::bigint AND e.statu_id IS NOT DISTINCT FROM $4::int AND e.uretim_emri_id = ANY($5::int[])`;
// kollar: emre katılmış kollar. Kol katılmadan basılan etiket kolun emrinde kalır, parçası katıldığı emrin satırındadır.
const anahtarDegerleri = (a: UretimEtiketiAnahtari, kollar: readonly number[]): unknown[] => [a.konumId, a.malzemeId, a.partiId, a.statuId, [a.uretimEmriId, ...kollar]];

// Aynı satıra eşzamanlı iki basım ya da basımla teslim aynı payı iki kez saymasın: işlem sonuna kadar satır anahtarı kilitlenir.
export const uretimEtiketiSatiriniKilitle = async (db: Db, a: UretimEtiketiAnahtari): Promise<void> => {
  await islemKilidiAl(db, `stok_uretim_etiketi:${a.konumId}:${a.malzemeId}:${a.partiId ?? ''}:${a.statuId ?? ''}:${a.uretimEmriId}`);
};

// 4652 D2: Basılacaklar'da bekleyebilecek üretim etiketleri: `baslangic`tan sonra açılanlar (basılıp basılmadığına Etiket Merkezi bakar).
export const etiketUretimEtiketleri = (db: Db, baslangic: string): Promise<UretimEtiketiHam[]> =>
  db.sorgu(`${SECIM} WHERE e.zaman >= $1::timestamptz ORDER BY e.zaman, e.id`, [baslangic]);

export const uretimEtiketiKaynaktan = (db: Db, kaynakKimligi: string): Promise<UretimEtiketiHam | null> =>
  db.tek(`${SECIM} WHERE e.kaynak_kimligi = $1`, [kaynakKimligi]);

export const uretimEtiketleriBul = (db: Db, idler: readonly number[]): Promise<UretimEtiketiHam[]> =>
  idler.length === 0 ? Promise.resolve([]) : db.sorgu(`${SECIM} WHERE e.id = ANY($1::int[]) ORDER BY e.id`, [[...idler]]);

export const sonUretimEtiketi = (db: Db, a: UretimEtiketiAnahtari, kollar: readonly number[]): Promise<UretimEtiketiHam | null> =>
  db.tek(`${SECIM} WHERE ${ANAHTAR} ORDER BY e.id DESC LIMIT 1`, anahtarDegerleri(a, kollar));

// 4580: itiraz iadesi teslim alınınca parça etiketiyle geri gelmiştir; itiraz edilen teslimin bağlı payı iade adedi kadar yeniden açılır.
// Teslim etiketleri eskiden yeniye tükettiği için iade yeniden eskiye geri açar; bağ satırı silinmez, sayım okumada düzelir.
const GERI = `SELECT b.etiket_id, greatest(0, least(b.miktar, coalesce(r.alinan, r.miktar)
      - coalesce(sum(b.miktar) OVER (PARTITION BY b.teslim_id ORDER BY b.etiket_id DESC ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0))) AS geri
    FROM stok_uretim_etiketi_teslim b JOIN stok_teslim t ON t.id = b.teslim_id JOIN stok_teslim r ON r.id = t.iade_teslim_id
   WHERE t.durum = 'teslim' AND r.durum = 'teslim'`;
const ACIK = `SELECT e.id AS "etiketId", e.konum_id AS "konumId", e.malzeme_id AS "malzemeId", e.parti_id::int AS "partiId", e.statu_id AS "statuId",
    e.uretim_emri_id AS "uretimEmriId",
    (e.miktar - coalesce((SELECT sum(b.miktar) FROM stok_uretim_etiketi_teslim b JOIN stok_teslim t ON t.id = b.teslim_id
                           WHERE b.etiket_id = e.id AND t.durum IN ('yolda', 'teslim')), 0)
              + coalesce((SELECT sum(g.geri) FROM (${GERI} AND b.teslim_id IN (SELECT x.teslim_id FROM stok_uretim_etiketi_teslim x WHERE x.etiket_id = e.id)) g
                         WHERE g.etiket_id = e.id), 0))::text AS acik
  FROM stok_uretim_etiketi e`;
// 4569: emrin bu konumdaki üretim etiketleri açık payı ve yoldaki teslime bağı ile (yeni önce, en çok `sinir`).
export interface KonumEmirEtiketi { malzemeId: number; statuId: number | null; id: number; no: string; miktar: string; kisiId: number; zaman: string; hedefOpNo: number; hedefAd: string | null; fason: boolean; acik: string; yolda: boolean }
export const konumEmirUretimEtiketleri = (db: Db, konumId: number, uretimEmriId: number, sinir: number): Promise<KonumEmirEtiketi[]> =>
  db.sorgu(
    `WITH a AS (${ACIK} WHERE e.konum_id = $1 AND e.uretim_emri_id = $2)
     SELECT e.id, e.no, e.malzeme_id AS "malzemeId", e.statu_id AS "statuId", e.miktar::text AS miktar, e.kisi_id AS "kisiId", ${zamanMetni('e.zaman')} AS zaman, e.hedef_op_no AS "hedefOpNo", e.hedef_ad AS "hedefAd", e.fason,
            a.acik, EXISTS (SELECT 1 FROM stok_uretim_etiketi_teslim b JOIN stok_teslim t ON t.id = b.teslim_id WHERE b.etiket_id = e.id AND t.durum = 'yolda') AS yolda
       FROM stok_uretim_etiketi e JOIN a ON a."etiketId" = e.id
      ORDER BY e.id DESC LIMIT $3`, [konumId, uretimEmriId, sinir]);
// Satırın etiketleri açık paylarıyla (eski önce); payı biten etiket de döner (sıfır), dağıtım onu atlar.
export const satirinAcikEtiketPaylari = (db: Db, a: UretimEtiketiAnahtari, kollar: readonly number[]): Promise<AcikEtiketPayi[]> =>
  db.sorgu(`${ACIK} WHERE ${ANAHTAR} ORDER BY e.id`, anahtarDegerleri(a, kollar));
// 4862: partisiz satırda birden çok emrin (birbirine katılmış) etiketleri birlikte.
export const lotsuzSatirinAcikEtiketleri = (db: Db, a: { konumId: number; malzemeId: number; statuId: number; emirler: readonly number[] }): Promise<AcikEtiketPayi[]> =>
  db.sorgu(`${ACIK} WHERE e.konum_id = $1 AND e.malzeme_id = $2 AND e.parti_id IS NULL AND e.statu_id = $3 AND e.uretim_emri_id = ANY($4::int[]) ORDER BY e.id`,
    [a.konumId, a.malzemeId, a.statuId, [...a.emirler]]);
// Sepet okuması için konumdaki bütün etiketler; satırlar istemcide değil serviste anahtarla toplanır.
export const konumunAcikEtiketPaylari = (db: Db, konumId: number): Promise<AcikEtiketPayi[]> =>
  db.sorgu(`${ACIK} WHERE e.konum_id = $1 ORDER BY e.id`, [konumId]);

export interface UretimEtiketiYeni extends UretimEtiketiAnahtari {
  no: string; kaynakKimligi: string; cikisOpNo: number; hedefOpNo: number; hedefAd: string | null; fason: boolean; miktar: string; kisiId: number;
}
export const uretimEtiketiYaz = async (db: Db, e: UretimEtiketiYeni): Promise<number> => (await db.tek<{ id: number }>(
  `INSERT INTO stok_uretim_etiketi (no, kaynak_kimligi, konum_id, malzeme_id, parti_id, statu_id, uretim_emri_id, cikis_op_no, hedef_op_no, hedef_ad, fason, miktar, kisi_id)
   VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING id`,
  [e.no, e.kaynakKimligi, e.konumId, e.malzemeId, e.partiId, e.statuId, e.uretimEmriId, e.cikisOpNo, e.hedefOpNo, e.hedefAd, e.fason, e.miktar, e.kisiId]))!.id;

export const uretimEtiketiTeslimeBagla = async (db: Db, baglar: readonly { etiketId: number; teslimId: number; miktar: string }[]): Promise<void> => {
  for (const b of baglar) {
    await db.sorgu('INSERT INTO stok_uretim_etiketi_teslim (etiket_id, teslim_id, miktar) VALUES ($1, $2, $3)', [b.etiketId, b.teslimId, b.miktar]);
  }
};
// Teslime bağlanan etiketler (teslim etiketi yalnız etiketsiz kısmı için basılır).
export const teslimEtiketBaglari = (db: Db, teslimIdler: readonly number[]): Promise<{ teslimId: number; etiketId: number; etiketNo: string; miktar: string }[]> =>
  teslimIdler.length === 0 ? Promise.resolve([]) : db.sorgu(
    `SELECT b.teslim_id AS "teslimId", b.etiket_id AS "etiketId", e.no AS "etiketNo", b.miktar::text AS miktar
       FROM stok_uretim_etiketi_teslim b JOIN stok_uretim_etiketi e ON e.id = b.etiket_id WHERE b.teslim_id = ANY($1::int[]) ORDER BY b.teslim_id, b.etiket_id`,
    [[...teslimIdler]]);
