import type { Db } from '#cekirdek/db.ts';
import { TEK_GIDEN } from '../../sorgular.ts';

// 4850: devralınan emrin SmartES kuyruğu. Emrin satırları aynadaki iş emri numarasıyla bulunur ($1: emrin adımları); başka emrin adımına çıkan
// satır alınmaz. Operasyonu okunmayan fire satırı adımsız kalır, yine bu emrindir.
export type Kapanma = 'devralma' | 'baska-kanal';
const NOLAR = 'SELECT e.smartes_no FROM smartes_is_emri e WHERE e.adim_id = ANY($1::int[])';
const DURUMLAR = `SELECT d.smartes_id, g.is_emri_id, d.saglam, d.baslangic FROM smartes_is_emri_durumu d ${TEK_GIDEN}
     WHERE d.is_emri_no IN (${NOLAR}) AND (g.is_emri_id IS NULL OR g.is_emri_id = ANY($1::int[]))`;
const REDLER = `SELECT d.smartes_id, g.is_emri_id, d.adet, d.zaman AS baslangic, coalesce(d.neden, d.neden_kodu) AS ad FROM (SELECT r.*, NULL::text AS operasyon_kodu FROM smartes_red r) d ${TEK_GIDEN}
     WHERE d.is_emri_no IN (${NOLAR}) AND (g.is_emri_id IS NULL OR g.is_emri_id = ANY($1::int[]))`;
const ACIK_ONAY = "o.durum IN ('bekliyor', 'hata')";
const ACIK_HAREKET = "h.durum IN ('bekliyor', 'kisi-bekliyor', 'hata')";

export const emrinGruplari = async (db: Db, adimIdleri: readonly number[]): Promise<string[]> => (await db.sorgu<{ grup: string }>(
  'SELECT DISTINCT btrim(smartes_no) AS grup FROM smartes_is_emri WHERE adim_id = ANY($1::int[]) ORDER BY 1', [[...adimIdleri]])).map((x) => x.grup);

// Okuma turu satırı yazıp kuyruğa almadan önce adımın ayna satırını paylaşır; devralma aynı satırı yazma için kilitler. Biri ötekinin yazdığını
// görmeden kuyruğu kapatamaz ya da kuyruğa satır ekleyemez. Aynada satırı olmayan (CORE'un gönderdiği) adımda false.
export const adimAynasiniPaylas = async (db: Db, isEmriId: number): Promise<boolean> =>
  (await db.sorgu('SELECT 1 FROM smartes_is_emri WHERE adim_id = $1 ORDER BY smartes_id FOR SHARE', [isEmriId])).length > 0;

const satirlariKilitle = async (db: Db, idler: number[]): Promise<void> => {
  await db.sorgu(`SELECT 1 FROM smartes_is_emri_durumu x WHERE x.smartes_id IN (SELECT y.smartes_id FROM (${DURUMLAR}) y) ORDER BY x.smartes_id FOR UPDATE OF x`, [idler]);
  await db.sorgu(`SELECT 1 FROM smartes_red x WHERE x.smartes_id IN (SELECT y.smartes_id FROM (${REDLER}) y) ORDER BY x.smartes_id FOR UPDATE OF x`, [idler]);
};
// Sıra okuma turununkiyle aynıdır: satır, ayna, kuyruk. Ayna kilidini beklerken eklenen satırlar ikinci geçişte kilitlenir.
export async function kuyruguKilitle(db: Db, adimIdleri: readonly number[]): Promise<void> {
  const idler = [...adimIdleri];
  await satirlariKilitle(db, idler);
  await db.sorgu('SELECT 1 FROM smartes_is_emri WHERE adim_id = ANY($1::int[]) ORDER BY smartes_id FOR UPDATE', [idler]);
  await satirlariKilitle(db, idler);
  await db.sorgu(
    `SELECT 1 FROM smartes_adet_onayi o WHERE ${ACIK_ONAY} AND (o.smartes_id IN (SELECT y.smartes_id FROM (${DURUMLAR}) y) OR o.red_id IN (SELECT y.smartes_id FROM (${REDLER}) y))
      ORDER BY o.id FOR UPDATE OF o`, [idler]);
  await db.sorgu(`SELECT 1 FROM smartes_hareket h WHERE ${ACIK_HAREKET} AND h.smartes_id IN (SELECT y.smartes_id FROM (${DURUMLAR}) y) ORDER BY h.smartes_id, h.sira FOR UPDATE OF h`, [idler]);
}

// Yazılmamış kuyruk ve kuyruğa hiç girmemiş fark. Senkron açılışından önce başlamış satır emrin tabanındadır, farkı aranmaz.
const KAPANACAKLAR = `
  SELECT y.is_emri_id, 'sayim' AS ne, o.adet, 1 AS satir, NULL::text AS ad FROM (${DURUMLAR}) y JOIN smartes_adet_onayi o ON o.smartes_id = y.smartes_id WHERE ${ACIK_ONAY}
  UNION ALL SELECT y.is_emri_id, 'fire', o.adet, 1, y.ad FROM (${REDLER}) y JOIN smartes_adet_onayi o ON o.red_id = y.smartes_id WHERE ${ACIK_ONAY}
  UNION ALL SELECT y.is_emri_id, 'sayim', y.saglam - t.toplam, 0, NULL FROM (${DURUMLAR}) y
     CROSS JOIN LATERAL (SELECT coalesce(sum(o.adet), 0)::int AS toplam FROM smartes_adet_onayi o WHERE o.smartes_id = y.smartes_id AND o.tur = 'saglam') t
    WHERE y.saglam <> t.toplam AND y.baslangic >= $2::timestamptz
  UNION ALL SELECT y.is_emri_id, 'fire', y.adet - t.toplam, 0, y.ad FROM (${REDLER}) y
     CROSS JOIN LATERAL (SELECT coalesce(sum(o.adet), 0)::int AS toplam FROM smartes_adet_onayi o WHERE o.red_id = y.smartes_id) t
    WHERE y.adet <> t.toplam AND y.baslangic >= $2::timestamptz
  UNION ALL SELECT y.is_emri_id, 'hareket', 0, 1, NULL FROM (${DURUMLAR}) y JOIN smartes_hareket h ON h.smartes_id = y.smartes_id WHERE ${ACIK_HAREKET}`;

// Adım başına kapanacak adet ve kayıt sayısı; adımı bilinmeyen satırlar isEmriId null ile gelir. hurda: firenin CORE'a hurda yazılacak kısmı;
// türü, yazımdaki gibi fire adının şimdiki eşlemesindendir.
export interface KapanacakOzeti { isEmriId: number | null; sayim: number; fire: number; hurda: number; sayimSatiri: number; hareket: number }
export const kapanacaklar = (db: Db, adimIdleri: readonly number[], acilis: Date): Promise<KapanacakOzeti[]> => db.sorgu<KapanacakOzeti>(
  `SELECT k.is_emri_id AS "isEmriId", coalesce(sum(k.adet) FILTER (WHERE k.ne = 'sayim'), 0)::int AS sayim, coalesce(sum(k.adet) FILTER (WHERE k.ne = 'fire'), 0)::int AS fire,
          coalesce(sum(k.adet) FILTER (WHERE EXISTS (SELECT 1 FROM smartes_ad_esleme f WHERE f.tur = 'fire' AND f.ad = k.ad AND f.sonuc = 'hurda')), 0)::int AS hurda,
          coalesce(sum(k.satir) FILTER (WHERE k.ne <> 'hareket'), 0)::int AS "sayimSatiri", coalesce(sum(k.satir) FILTER (WHERE k.ne = 'hareket'), 0)::int AS hareket
     FROM (${KAPANACAKLAR}) k GROUP BY k.is_emri_id`, [[...adimIdleri], acilis]);

// Baştan alınan işin satırında açılış tabanında sayılan adet: kopmaya kadar okunan; hiç okunmamışsa ilk okunanı. Aynanın onu görüp görmediği
// SmartES saatiyle kesin ayrılamaz: iki kez yazmaktansa yazılmaz, eksiği Devreye alma farkı gösterir.
const TABANDAKI = `CASE WHEN e.taban_ani IS NULL OR y.baslangic >= e.taban_ani THEN 0 ELSE coalesce(
       (SELECT sum(o.adet) FROM smartes_adet_onayi o WHERE o.smartes_id = y.smartes_id AND o.tur = 'saglam' AND o.olusma <= e.taban_ani),
       (SELECT o.adet FROM smartes_adet_onayi o WHERE o.smartes_id = y.smartes_id AND o.tur = 'saglam' ORDER BY o.id LIMIT 1), y.saglam) END`;
// SmartES'in adım için bildirdiği en yeni adet: açılış tabanı ile açılıştan sonra başlamış satırların toplamı. Ayna daha seyrek okunur.
export async function okunanAdetler(db: Db, adimIdleri: readonly number[], acilis: Date): Promise<Map<number, number>> {
  return new Map((await db.sorgu<{ id: number; adet: number }>(
    `SELECT e.adim_id AS id, (sum(e.taban_yazilan) + coalesce((SELECT sum(y.saglam - ${TABANDAKI}) FROM (${DURUMLAR}) y WHERE y.is_emri_id = e.adim_id AND y.baslangic >= $2::timestamptz), 0))::int AS adet
       FROM smartes_is_emri e WHERE e.adim_id = ANY($1::int[]) AND e.taban_yazilan IS NOT NULL GROUP BY e.adim_id, e.taban_ani`, [[...adimIdleri], acilis])).map((x) => [x.id, x.adet]));
}

// Satırlar kuyruguKilitle ile kilitlenmiş olmalıdır. Kuyruk satırların o anki adedine getirilir: yalnız sonraki artış fark olur.
// hareketiKalanlar: hareketleri açık kalan adımlar.
export async function kuyruguKapat(db: Db, adimIdleri: readonly number[], g: { acilis: Date; zaman: Date; hareketiKalanlar: readonly number[] }): Promise<void> {
  const idler = [...adimIdleri];
  await db.sorgu(
    `UPDATE smartes_adet_onayi o SET durum = 'kapandi', kapanma = 'devralma', karar_zamani = $2, bekleme = NULL, hata = NULL
      WHERE ${ACIK_ONAY} AND (o.smartes_id IN (SELECT y.smartes_id FROM (${DURUMLAR}) y) OR o.red_id IN (SELECT y.smartes_id FROM (${REDLER}) y))`, [idler, g.zaman]);
  await db.sorgu(
    `INSERT INTO smartes_adet_onayi (smartes_id, tur, adet, duzeltme, olusma, durum, kapanma, karar_zamani)
     SELECT y.smartes_id, 'saglam', y.saglam - t.toplam, t.satir > 0, $2, 'kapandi', 'devralma', $2 FROM (${DURUMLAR}) y
      CROSS JOIN LATERAL (SELECT coalesce(sum(o.adet), 0)::int AS toplam, count(*) AS satir FROM smartes_adet_onayi o WHERE o.smartes_id = y.smartes_id AND o.tur = 'saglam') t
      WHERE y.saglam <> t.toplam AND y.baslangic >= $3::timestamptz`, [idler, g.zaman, g.acilis]);
  await db.sorgu(
    `INSERT INTO smartes_adet_onayi (red_id, tur, adet, duzeltme, olusma, durum, kapanma, karar_zamani)
     SELECT y.smartes_id, 'hurda', y.adet - t.toplam, t.satir > 0, $2, 'kapandi', 'devralma', $2 FROM (${REDLER}) y
      CROSS JOIN LATERAL (SELECT coalesce(sum(o.adet), 0)::int AS toplam, count(*) AS satir FROM smartes_adet_onayi o WHERE o.red_id = y.smartes_id) t
      WHERE y.adet <> t.toplam AND y.baslangic >= $3::timestamptz`, [idler, g.zaman, g.acilis]);
  await db.sorgu(`UPDATE smartes_hareket h SET durum = 'kapandi', kapanma = 'devralma', hata = NULL
      WHERE ${ACIK_HAREKET} AND h.smartes_id IN (SELECT y.smartes_id FROM (${DURUMLAR}) y WHERE y.is_emri_id IS NULL OR y.is_emri_id <> ALL ($2::int[]))`, [idler, [...g.hareketiKalanlar]]);
  await db.sorgu(`UPDATE smartes_is_emri_durumu x SET adet_okuma = x.son_okuma WHERE x.adet_okuma IS NULL AND x.smartes_id IN (SELECT y.smartes_id FROM (${DURUMLAR}) y)`, [idler]);
  // Geçmiş sayım okuması bitmiş sayılır; bundan sonra okunan eski kayıt zaten kapalı girer.
  await db.sorgu('UPDATE smartes_is_emri SET gecmis_sayim_bitti = $2 WHERE adim_id = ANY($1::int[]) AND gecmis_sayim_bitti IS NULL', [idler, g.zaman]);
}

// Devralmadan önce başlamış, ilk kez şimdi okunan satırın ilk adedi: kuyruğa kapanmış girer.
export const kapaliSayimEkle = (db: Db, g: { kaynak: { smartesId: number } | { redId: number }; tur: 'saglam' | 'hurda'; adet: number; zaman: Date }): Promise<unknown> => db.sorgu(
  `INSERT INTO smartes_adet_onayi (smartes_id, red_id, tur, adet, duzeltme, olusma, durum, kapanma, karar_zamani) VALUES ($1, $2, $3, $4, false, $5, 'kapandi', 'devralma', $5)`,
  ['smartesId' in g.kaynak ? g.kaynak.smartesId : null, 'redId' in g.kaynak ? g.kaynak.redId : null, g.tur, g.adet, g.zaman]);

export const sayimiKapat = (db: Db, id: number, kapanma: Kapanma, zaman: Date): Promise<unknown> => db.sorgu(
  `UPDATE smartes_adet_onayi o SET durum = 'kapandi', kapanma = $2, karar_zamani = $3, bekleme = NULL, hata = NULL WHERE o.id = $1 AND ${ACIK_ONAY}`, [id, kapanma, zaman]);
export const hareketiKapat = (db: Db, smartesId: number, sira: number, kapanma: Kapanma): Promise<unknown> => db.sorgu(
  `UPDATE smartes_hareket h SET durum = 'kapandi', kapanma = $3, hata = NULL WHERE h.smartes_id = $1 AND h.sira = $2 AND ${ACIK_HAREKET}`, [smartesId, sira, kapanma]);
