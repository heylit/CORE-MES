import type { Db } from '#cekirdek/db.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import { EKSI_KAPANDI } from '../../kurallar.ts';

// 4570: teslimsiz üretim etiketi. Satır anahtarı sepet satırınınkidir (konum, malzeme, parti, statü, emir); bir etiketin açık payı
// miktarından yalnız yolda ya da teslim edilmiş teslime bağlanan düşülerek bulunur (red ve iptal bağı silinmez, sayılmaz).
export interface UretimEtiketiAnahtari { konumId: number; malzemeId: number; partiId: number | null; statuId: number | null; uretimEmriId: number }
export interface UretimEtiketiHam extends UretimEtiketiAnahtari {
  id: number; no: string; cikisOpNo: number; hedefOpNo: number; hedefAd: string | null; fason: boolean; miktar: string; kisiId: number; zaman: string;
}
// bekleyen: yerinde çıkan payın aynı satırda kalite kararı beklemeye geçmiş olanı; sorgu değil, çıkışları düşen okuma (etiket-payi.ts) doldurur.
export interface AcikEtiketPayi extends UretimEtiketiAnahtari { etiketId: number; an: number; acik: string; bekleyen?: string }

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
    e.uretim_emri_id AS "uretimEmriId", (extract(epoch FROM e.zaman) * 1000000)::float8 AS an,
    (e.miktar - coalesce((SELECT sum(b.miktar) FROM stok_uretim_etiketi_teslim b JOIN stok_teslim t ON t.id = b.teslim_id
                           WHERE b.etiket_id = e.id AND t.durum IN ('yolda', 'teslim')), 0)
              + coalesce((SELECT sum(g.geri) FROM (${GERI} AND b.teslim_id IN (SELECT x.teslim_id FROM stok_uretim_etiketi_teslim x WHERE x.etiket_id = e.id)) g
                         WHERE g.etiket_id = e.id), 0))::text AS acik
  FROM stok_uretim_etiketi e`;
// 4569: emrin ve ona katılmış kolların bu konumdaki üretim etiketleri açık payı ve yoldaki teslime bağı ile (yeni önce, en çok `sinir`).
export interface KonumEmirEtiketi { malzemeId: number; statuId: number | null; id: number; no: string; miktar: string; kisiId: number; zaman: string; hedefOpNo: number; hedefAd: string | null; fason: boolean; acik: string; yolda: boolean }
export const konumEmirUretimEtiketleri = (db: Db, konumId: number, emirler: readonly number[], sinir: number): Promise<KonumEmirEtiketi[]> =>
  db.sorgu(
    `WITH a AS (${ACIK} WHERE e.konum_id = $1 AND e.uretim_emri_id = ANY($2::int[]))
     SELECT e.id, e.no, e.malzeme_id AS "malzemeId", e.statu_id AS "statuId", e.miktar::text AS miktar, e.kisi_id AS "kisiId", ${zamanMetni('e.zaman')} AS zaman, e.hedef_op_no AS "hedefOpNo", e.hedef_ad AS "hedefAd", e.fason,
            a.acik, EXISTS (SELECT 1 FROM stok_uretim_etiketi_teslim b JOIN stok_teslim t ON t.id = b.teslim_id WHERE b.etiket_id = e.id AND t.durum = 'yolda') AS yolda
       FROM stok_uretim_etiketi e JOIN a ON a."etiketId" = e.id
      ORDER BY e.id DESC LIMIT $3`, [konumId, [...emirler], sinir]);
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

// 5348: konumun serbest satırlarından, verilen malzemelerde etiketten sonraki çıkışlar ve aynı satıra taşımayla dönüşler; geri alınan
// hareket yoktur. karsi: parçanın gittiği ya da geldiği satır. Teslimin gönderilen adedi etikete bağlıdır, burada yalnız gönderilenden
// fazla alınanı döner. Sayım düzeltmesi çıkış değildir: parça hiç işlenmemiştir, kâğıdı elde kalır (satır "etiketi fazla" gösterir) ve yeniden
// sayılan parçaya geçer. Düzeltme ya girişi geri alır ya da parçayı aynı yerde geldiği statüye döndürür; iki statü arasındaki ilk hareketin yönü
// işlemenin yönüdür, tersi düzeltmedir.
export interface SatirHareketi { donus: boolean; malzemeId: number; partiId: number | null; statuId: number | null; emirId: number | null; an: number; miktar: string; karsi: string | null; kararaCikti: boolean }
const YER = (yon: 'kaynak' | 'hedef', parti: string): string => `concat_ws(':', h.${yon}_konum_id, coalesce(${parti}, 0), coalesce(h.${yon}_statu_id, 0), coalesce(h.${yon}_kalite_durumu, 'serbest'))`;
const AN = '(extract(epoch FROM h.zaman) * 1000000)::float8 AS an';
// Eksinin kapanışı parçayı lotuna yazar, yerinden oynatmaz: kapanışın hareketleri sayılmaz, geri alıp lotla yeniden yazdığı çıkış yerinde kalır.
const EKSI_KAPANISI = (h: string): string => `coalesce(${h}.aciklama LIKE '%${EKSI_KAPANDI}%', false)`;
const ETIKETTEN_SONRA = (cikis: boolean): string => `h.malzeme_id = ANY($2::int[]) AND h.zaman >= to_timestamp($3::float8 / 1000000) - interval '1 second'
        AND NOT (${cikis ? 'h.parti_id IS NULL AND ' : ''}${EKSI_KAPANISI('h')}) AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id AND NOT ${EKSI_KAPANISI('g')})`;
const SAYIM_DUZELTMESI = `(h.tur = 'transfer' AND h.hedef_konum_id = h.kaynak_konum_id AND h.hedef_statu_id IS DISTINCT FROM h.kaynak_statu_id
        AND coalesce((SELECT i.hedef_statu_id IS NOT DISTINCT FROM h.kaynak_statu_id FROM stok_hareketi i
                       WHERE i.tur = 'transfer' AND NOT ${EKSI_KAPANISI('i')} AND i.malzeme_id = h.malzeme_id AND i.uretim_emri_id IS NOT DISTINCT FROM h.uretim_emri_id
                         AND i.hedef_konum_id = i.kaynak_konum_id
                         AND ((i.kaynak_statu_id IS NOT DISTINCT FROM h.kaynak_statu_id AND i.hedef_statu_id IS NOT DISTINCT FROM h.hedef_statu_id)
                           OR (i.kaynak_statu_id IS NOT DISTINCT FROM h.hedef_statu_id AND i.hedef_statu_id IS NOT DISTINCT FROM h.kaynak_statu_id))
                       ORDER BY i.id LIMIT 1), false))`;
const KARARA_CIKTI = `(h.tur = 'transfer' AND h.hedef_konum_id = h.kaynak_konum_id AND h.hedef_statu_id IS NOT DISTINCT FROM h.kaynak_statu_id
        AND coalesce(h.hedef_parti_id, h.parti_id) IS NOT DISTINCT FROM h.parti_id AND h.hedef_kalite_durumu IS NOT DISTINCT FROM 'karar_bekliyor')`;
export const serbestSatirHareketleri = (db: Db, konumId: number, malzemeIdler: readonly number[], enEski: number): Promise<SatirHareketi[]> =>
  db.sorgu(
    `SELECT false AS donus, h.malzeme_id AS "malzemeId", h.parti_id::int AS "partiId", h.kaynak_statu_id AS "statuId", h.uretim_emri_id AS "emirId", ${AN},
            (h.miktar - coalesce(t.miktar, 0))::text AS miktar, CASE WHEN h.tur = 'transfer' THEN ${YER('hedef', 'coalesce(h.hedef_parti_id, h.parti_id)')} END AS karsi,
            ${KARARA_CIKTI} AS "kararaCikti"
       FROM stok_hareketi h LEFT JOIN stok_teslim t ON t.hareket_id = h.id
      WHERE h.kaynak_konum_id = $1 AND ${ETIKETTEN_SONRA(true)} AND coalesce(h.kaynak_kalite_durumu, 'serbest') = 'serbest' AND h.miktar > coalesce(t.miktar, 0)
        AND NOT (h.tur = 'geri_alma' AND h.hedef_konum_id IS NULL) AND NOT ${SAYIM_DUZELTMESI}
     UNION ALL
     SELECT true, h.malzeme_id, coalesce(h.hedef_parti_id, h.parti_id)::int, h.hedef_statu_id, h.uretim_emri_id, ${AN}, h.miktar::text, ${YER('kaynak', 'h.parti_id')}, false
       FROM stok_hareketi h
      WHERE h.hedef_konum_id = $1 AND h.tur = 'transfer' AND ${ETIKETTEN_SONRA(false)} AND coalesce(h.hedef_kalite_durumu, 'serbest') = 'serbest'
      ORDER BY an`, [konumId, [...malzemeIdler], enEski]);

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
