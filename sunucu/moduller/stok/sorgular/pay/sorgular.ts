import type { Db } from '#cekirdek/db.ts';
import type { EskiPayDevri, PayDevri, PayYeri } from '../../pay-kurallar.ts';

// 5247: parça sahibi kaydı. Bu tabloları yalnız bu dosya okur ve yazar; hiçbir liste, ekran ve sınır onları okumaz.
export interface PayHam extends PayYeri { emirId: number | null; miktar: string }
export type EskiPayDevriHam = Omit<EskiPayDevri, 'kalan'> & { kalan: string };
type Yerler = [number[], (number | null)[], number[], string[]];
const dizile = (y: readonly PayYeri[]): Yerler => [y.map((x) => x.konumId), y.map((x) => x.partiId), y.map((x) => x.statuId), y.map((x) => x.kaliteDurumu)];
const YERLER = 'unnest($2::int[], $3::bigint[], $4::int[], $5::text[]) AS y(k, p, s, q)';
const AYNI_YER = (a: string): string => `${a}.konum_id = y.k AND ${a}.parti_id IS NOT DISTINCT FROM y.p AND ${a}.statu_id = y.s AND ${a}.kalite_durumu = y.q`;
const PAY_JSON = `json_build_object('konumId', p.konum_id, 'partiId', p.parti_id, 'statuId', p.statu_id, 'kaliteDurumu', p.kalite_durumu, 'emirId', p.uretim_emri_id, 'miktar', p.miktar::text)`;

// Hareketin iki satırı, malzemenin kaydı açıksa, tetik paya dokunmadan önce kilitlenir: pay satırı bakiyeden önce kilitlenseydi sıra öteki yollarla ters düşerdi.
export const payIcinBakiyeKilitle = (db: Db, malzemeId: number, yerler: readonly PayYeri[]): Promise<unknown[]> => db.sorgu(
  `SELECT b.id FROM stok_bakiye b JOIN ${YERLER} ON ${AYNI_YER('b')}
    WHERE b.malzeme_id = $1 AND EXISTS (SELECT 1 FROM stok_pay_acilis a WHERE a.malzeme_id = $1 AND a.kapanis IS NULL) ORDER BY b.id FOR UPDATE OF b`, [malzemeId, ...dizile(yerler)]);

export interface PayDurumu {
  acilisId: number;
  sonHareketId: number | null;
  // Hareketin işi; yazılmamışsa lotun işi.
  sahip: number | null;
  // Geri dönecek devir olabilir: geri alınan hareketin ya da işin hedef satırda daha önce aldıklarının.
  devirVar: boolean;
  paylar: PayHam[];
}
export interface PayDurumuIstegi { malzemeId: number; statuler: readonly number[]; uretimEmriId: number | null; partiId: number | null; geriAlinanId: number | null; hedef: PayYeri | null }
// Kaydı açık olmayan malzemede null.
export const payDurumu = (db: Db, h: PayDurumuIstegi): Promise<PayDurumu | null> => db.tek(
  `WITH a AS (SELECT a.id, a.son_hareket_id, COALESCE($3::int, (SELECT p.uretim_emri_id FROM stok_parti p WHERE p.id = $4)) AS sahip
                FROM stok_pay_acilis a WHERE a.malzeme_id = $1 AND a.kapanis IS NULL)
   SELECT a.id AS "acilisId", a.son_hareket_id::int AS "sonHareketId", a.sahip,
          EXISTS (SELECT 1 FROM stok_pay_devri d WHERE d.acilis_id = a.id AND d.neden = 'alma'
             AND (d.hareket_id = $5 OR ($5::bigint IS NULL AND d.yeni_emir_id = a.sahip AND d.konum_id = $6 AND d.parti_id IS NOT DISTINCT FROM $7 AND d.statu_id = $8 AND d.kalite_durumu = $9))) AS "devirVar",
          COALESCE((SELECT json_agg(${PAY_JSON} ORDER BY p.id) FROM stok_pay p WHERE p.malzeme_id = $1 AND p.statu_id = ANY($2::int[])), '[]') AS paylar
     FROM a`,
  [h.malzemeId, h.statuler, h.uretimEmriId, h.partiId, h.geriAlinanId, h.hedef?.konumId ?? null, h.hedef?.partiId ?? null, h.hedef?.statuId ?? null, h.hedef?.kaliteDurumu ?? null]);
export const malzemeninPaylari = (db: Db, malzemeId: number, statuler: readonly number[]): Promise<PayHam[]> => db.sorgu(
  `SELECT p.konum_id AS "konumId", p.parti_id::int AS "partiId", p.statu_id AS "statuId", p.kalite_durumu AS "kaliteDurumu", p.uretim_emri_id AS "emirId", p.miktar
     FROM stok_pay p WHERE p.malzeme_id = $1 AND p.statu_id = ANY($2::int[]) ORDER BY p.id`, [malzemeId, statuler]);

// Elle ayırmanın alacağı yerler, bakiyenin çıkış sırasıyla.
export const ayrilabilenYerler = (db: Db, malzemeId: number, statuId: number): Promise<PayYeri[]> => db.sorgu(
  `SELECT b.konum_id AS "konumId", b.parti_id::int AS "partiId", b.statu_id AS "statuId", b.kalite_durumu AS "kaliteDurumu" FROM stok_bakiye b
    WHERE b.malzeme_id = $1 AND b.statu_id = $2 AND b.kalite_durumu IN ('serbest', 'sartli') ORDER BY b.kalite_durumu, b.ilk_giris, b.id`, [malzemeId, statuId]);
// İşin kaydı açık malzemede kaç yerde parçası durur; kaydı kapalıysa 0.
export const isinAcikPayYeri = async (db: Db, malzemeId: number, statuId: number, emirId: number): Promise<number> => (await db.tek<{ n: number }>(
  `SELECT count(*)::int AS n FROM stok_pay p JOIN stok_pay_acilis a ON a.malzeme_id = p.malzeme_id AND a.kapanis IS NULL
    WHERE p.malzeme_id = $1 AND p.statu_id = $2 AND p.uretim_emri_id = $3 AND p.miktar > 0`, [malzemeId, statuId, emirId]))!.n;
// İşin duran parçasının malzemeleri ve hâlleri; kapanan işin artanı bunlarda aranır.
export const isinPayHalleri = (db: Db, emirId: number): Promise<{ malzemeId: number; statuId: number }[]> => db.sorgu(
  `SELECT DISTINCT p.malzeme_id AS "malzemeId", p.statu_id AS "statuId" FROM stok_pay p JOIN stok_pay_acilis a ON a.malzeme_id = p.malzeme_id AND a.kapanis IS NULL
    WHERE p.uretim_emri_id = $1 AND p.miktar > 0 ORDER BY 1, 2`, [emirId]);
// İş kapanınca artanının kapattığı ve daha geri dönmemiş eksiler.
export const kapanistaKapananlar = async (db: Db, emirId: number): Promise<(EskiPayDevriHam & { malzemeId: number })[]> => (await db.sorgu<EskiPayDevriHam & { malzemeId: number }>(
  `SELECT d.id::int AS id, d.hareket_id::int AS "hareketId", d.neden, json_build_object('konumId', d.konum_id, 'partiId', d.parti_id, 'statuId', d.statu_id, 'kaliteDurumu', d.kalite_durumu) AS yer,
          d.eski_emir_id AS eski, d.yeni_emir_id AS yeni, (d.miktar - COALESCE((SELECT sum(g.miktar) FROM stok_pay_devri g WHERE g.geri_alinan_id = d.id), 0))::text AS kalan, d.malzeme_id AS "malzemeId"
     FROM stok_pay_devri d JOIN stok_pay_acilis a ON a.id = d.acilis_id AND a.kapanis IS NULL
    WHERE d.eski_emir_id = $1 AND d.neden = 'kapanis' ORDER BY d.malzeme_id, d.id`, [emirId])).filter((d) => Number(d.kalan) > 0);

// Geri alınan hareketin almaları ve takasları. Hareket başkasını geri almıyor ama işin aynı parçada tersini yapmış daha eski hareketi varsa (sayım azaltıldı)
// işin hedef satırda aldıkları.
export const geriDonecekDevirler = (
  db: Db, h: { acilisId: number; hareketId: number; malzemeId: number; geriAlinanId: number | null; uretimEmriId: number | null; sahip: number | null; kaynakStatuId: number | null; hedef: PayYeri },
): Promise<EskiPayDevriHam[]> => db.sorgu(
  `WITH alma AS (
     SELECT DISTINCT d.hareket_id FROM stok_pay_devri d
      WHERE d.acilis_id = $1 AND d.neden = 'alma' AND (d.hareket_id = $4 OR (
        $4::bigint IS NULL AND d.hareket_id < $2 AND d.yeni_emir_id = $6 AND d.konum_id = $8 AND d.parti_id IS NOT DISTINCT FROM $9 AND d.statu_id = $10 AND d.kalite_durumu = $11
        AND EXISTS (SELECT 1 FROM stok_hareketi o WHERE o.uretim_emri_id = $5 AND o.malzeme_id = $3 AND o.id < $2 AND o.kaynak_statu_id = $10 AND o.hedef_statu_id = $7::int AND $7::int <> $10))))
   SELECT d.id::int AS id, d.hareket_id::int AS "hareketId", d.neden, json_build_object('konumId', d.konum_id, 'partiId', d.parti_id, 'statuId', d.statu_id, 'kaliteDurumu', d.kalite_durumu) AS yer,
          d.eski_emir_id AS eski, d.yeni_emir_id AS yeni, (d.miktar - COALESCE((SELECT sum(g.miktar) FROM stok_pay_devri g WHERE g.geri_alinan_id = d.id), 0))::text AS kalan
     FROM stok_pay_devri d WHERE d.acilis_id = $1 AND d.hareket_id IN (SELECT hareket_id FROM alma) AND d.neden IN ('alma', 'takas') ORDER BY d.id`,
  [h.acilisId, h.hareketId, h.malzemeId, h.geriAlinanId, h.uretimEmriId, h.sahip, h.kaynakStatuId, h.hedef.konumId, h.hedef.partiId, h.hedef.statuId, h.hedef.kaliteDurumu]);

// Hareketin dokunmadığı yer beklemeden kilitlenir: önce bakiye, sonra pay. İki iş birbirinin satırını beklerse sayım dururdu.
export async function baskaYerleriKilitle(db: Db, malzemeId: number, yerler: readonly PayYeri[]): Promise<void> {
  await db.sorgu(`SELECT b.id FROM stok_bakiye b JOIN ${YERLER} ON ${AYNI_YER('b')} WHERE b.malzeme_id = $1 ORDER BY b.id FOR UPDATE OF b NOWAIT`, [malzemeId, ...dizile(yerler)]);
  await db.sorgu(`SELECT stok_pay_kilitle($1, $2::int[], $3::bigint[], $4::int[], $5::text[])`, [malzemeId, ...dizile(yerler)]);
}
// Alacak işin başka yerde pay satırı yoksa kilitlenecek satır da yoktur; ekleme aynı satırı ekleyen işlemi en çok bu kadar bekler.
const BASKA_YER_BEKLEME = '20ms';
export const beklemeyiKisalt = async (db: Db): Promise<string> =>
  (await db.tek<{ eski: string }>(`WITH e AS MATERIALIZED (SELECT current_setting('lock_timeout') AS eski) SELECT e.eski, set_config('lock_timeout', $1, true) AS yeni FROM e`, [BASKA_YER_BEKLEME]))!.eski;
export const beklemeyiKoy = async (db: Db, deger: string): Promise<void> => { await db.sorgu("SELECT set_config('lock_timeout', $1, true)", [deger]); };

export async function payDevirleriniYaz(
  db: Db, k: { acilisId: number; malzemeId: number; hareketId: number | null; kisiId: number | null }, devirler: readonly (Omit<PayDevri, 'miktar'> & { miktar: string })[],
): Promise<void> {
  await db.sorgu(
    `INSERT INTO stok_pay_devri (acilis_id, hareket_id, kisi_id, konum_id, parti_id, statu_id, kalite_durumu, malzeme_id, miktar, eski_emir_id, yeni_emir_id, neden, geri_alinan_id)
     SELECT $1, $6, $7, d.k, d.p, d.s, d.q, $8, d.m, d.e, d.y, d.n, d.g
       FROM unnest($2::int[], $3::bigint[], $4::int[], $5::text[], $9::numeric[], $10::int[], $11::int[], $12::text[], $13::bigint[]) WITH ORDINALITY AS d(k, p, s, q, m, e, y, n, g, sira) ORDER BY d.sira`,
    [k.acilisId, ...dizile(devirler.map((d) => d.yer)), k.hareketId, k.kisiId, k.malzemeId,
      devirler.map((d) => d.miktar), devirler.map((d) => d.eski), devirler.map((d) => d.yeni), devirler.map((d) => d.neden), devirler.map((d) => d.geriAlinanId)]);
}
// Reddedilen ya da karar bekleyen satırda işlerin net parçası; işin ekrandaki payı bu satırları göstermez.
export const kapaliKaliteNetleri = (db: Db, malzemeId: number): Promise<(PayYeri & { uretimEmriId: number; net: string })[]> => db.sorgu(
  `SELECT a.k AS "konumId", a.p::int AS "partiId", a.s AS "statuId", a.q AS "kaliteDurumu", a.e AS "uretimEmriId", sum(a.n)::text AS net FROM (
     SELECT h.hedef_konum_id AS k, COALESCE(h.hedef_parti_id, h.parti_id) AS p, h.hedef_statu_id AS s, COALESCE(h.hedef_kalite_durumu, 'serbest') AS q, h.uretim_emri_id AS e, h.miktar AS n
       FROM stok_hareketi h WHERE h.malzeme_id = $1 AND h.hedef_konum_id IS NOT NULL
     UNION ALL
     SELECT h.kaynak_konum_id, h.parti_id, h.kaynak_statu_id, COALESCE(h.kaynak_kalite_durumu, 'serbest'), h.uretim_emri_id, -h.miktar
       FROM stok_hareketi h WHERE h.malzeme_id = $1 AND h.kaynak_konum_id IS NOT NULL) a
    WHERE a.s IS NOT NULL AND a.e IS NOT NULL AND a.q NOT IN ('serbest', 'sartli') GROUP BY 1, 2, 3, 4, 5 HAVING sum(a.n) > 0 ORDER BY 5`, [malzemeId]);
export const payAc = async (db: Db, malzemeId: number, satirlar: readonly (PayYeri & { uretimEmriId: number | null; miktar: string })[]): Promise<number> =>
  (await db.tek<{ id: number }>('SELECT stok_pay_ac($1, $2::jsonb) AS id', [malzemeId, JSON.stringify(satirlar)]))!.id;
// Açılış ile bakiye tek anlık görüntüden okunur: tablolar, satırlar hesaplanmadan beklemeden kilitlenir.
export const payTablolariniKilitle = async (db: Db): Promise<void> => { await db.sorgu('SELECT stok_pay_ac_kilidi()'); };
export const payDurumunuYaz = async (db: Db, acik: boolean): Promise<void> => { await db.sorgu('SELECT stok_pay_durum($1)', [acik]); };
export const payKaydiAcikMi = async (db: Db): Promise<boolean> =>
  (await db.tek<{ v: boolean }>('SELECT EXISTS (SELECT 1 FROM stok_pay_acilis WHERE malzeme_id IS NULL AND kapanis IS NULL) AS v'))!.v;
// Kaydı açık olmayan, hâli yazılmış hareketi ya da ayırması olan malzemeler.
export const acilacakMalzemeler = async (db: Db): Promise<number[]> => (await db.sorgu<{ m: number }>(
  `SELECT m FROM (SELECT DISTINCT malzeme_id AS m FROM stok_hareketi WHERE kaynak_statu_id IS NOT NULL OR hedef_statu_id IS NOT NULL
                  UNION SELECT malzeme_id FROM stok_rezerve WHERE statu_id IS NOT NULL) x
    WHERE NOT EXISTS (SELECT 1 FROM stok_pay_acilis a WHERE a.malzeme_id = x.m AND a.kapanis IS NULL) ORDER BY m`)).map((x) => x.m);
export const acikMalzemeler = async (db: Db): Promise<number[]> =>
  (await db.sorgu<{ m: number }>('SELECT malzeme_id AS m FROM stok_pay_acilis WHERE malzeme_id IS NOT NULL AND kapanis IS NULL ORDER BY 1')).map((x) => x.m);
export const malzemeninButunPaylari = (db: Db, malzemeId: number): Promise<PayHam[]> => db.sorgu(
  `SELECT p.konum_id AS "konumId", p.parti_id::int AS "partiId", p.statu_id AS "statuId", p.kalite_durumu AS "kaliteDurumu", p.uretim_emri_id AS "emirId", p.miktar
     FROM stok_pay p WHERE p.malzeme_id = $1 ORDER BY p.id`, [malzemeId]);

export const atolyeSaati = async (db: Db): Promise<number> => (await db.tek<{ s: number }>("SELECT extract(hour FROM now() AT TIME ZONE 'Europe/Istanbul')::int AS s"))!.s;
// ---- Gece denetimi -----------------------------------------------------------------------------------------------------
// İşlerin payı stoktaki miktarı tutmuyorsa 'toplam'; açılış satırları, sonraki hareketler ve devirler toplanınca kayıt çıkmıyorsa 'hareket'.
export const payTutarsizliklari = (db: Db): Promise<{ malzemeId: number; neden: 'toplam' | 'hareket' }[]> => db.sorgu(
  `WITH a AS (SELECT * FROM stok_pay_acilis WHERE kapanis IS NULL AND malzeme_id IS NOT NULL),
   h AS (SELECT h.*, COALESCE(h.uretim_emri_id, p.uretim_emri_id) AS sahip FROM stok_hareketi h JOIN a ON a.malzeme_id = h.malzeme_id AND h.id > COALESCE(a.son_hareket_id, 0) LEFT JOIN stok_parti p ON p.id = h.parti_id),
   t AS (SELECT malzeme_id FROM (SELECT x.malzeme_id, x.konum_id, x.parti_id, x.statu_id, x.kalite_durumu, x.miktar AS b, 0::numeric AS p FROM stok_bakiye x JOIN a ON a.malzeme_id = x.malzeme_id WHERE x.statu_id IS NOT NULL
           UNION ALL SELECT x.malzeme_id, x.konum_id, x.parti_id, x.statu_id, x.kalite_durumu, 0, x.miktar FROM stok_pay x JOIN a ON a.malzeme_id = x.malzeme_id) y
          GROUP BY malzeme_id, konum_id, parti_id, statu_id, kalite_durumu HAVING sum(b) <> sum(p)),
   o AS (SELECT malzeme_id FROM (
           SELECT a.malzeme_id, s.konum_id, s.parti_id, s.statu_id, s.kalite_durumu, s.uretim_emri_id AS sahip, s.miktar AS m, 0::numeric AS y FROM stok_pay_acilis_satiri s JOIN a ON a.id = s.acilis_id
           UNION ALL SELECT malzeme_id, kaynak_konum_id, parti_id, kaynak_statu_id, COALESCE(kaynak_kalite_durumu, 'serbest'), sahip, -miktar, 0 FROM h WHERE kaynak_konum_id IS NOT NULL
           UNION ALL SELECT malzeme_id, hedef_konum_id, COALESCE(hedef_parti_id, parti_id), hedef_statu_id, COALESCE(hedef_kalite_durumu, 'serbest'), sahip, miktar, 0 FROM h WHERE hedef_konum_id IS NOT NULL
           UNION ALL SELECT d.malzeme_id, d.konum_id, d.parti_id, d.statu_id, d.kalite_durumu, d.eski_emir_id, -d.miktar, 0 FROM stok_pay_devri d JOIN a ON a.id = d.acilis_id
           UNION ALL SELECT d.malzeme_id, d.konum_id, d.parti_id, d.statu_id, d.kalite_durumu, d.yeni_emir_id, d.miktar, 0 FROM stok_pay_devri d JOIN a ON a.id = d.acilis_id
           UNION ALL SELECT p.malzeme_id, p.konum_id, p.parti_id, p.statu_id, p.kalite_durumu, p.uretim_emri_id, 0, p.miktar FROM stok_pay p JOIN a ON a.malzeme_id = p.malzeme_id) y
          WHERE statu_id IS NOT NULL GROUP BY malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, sahip HAVING sum(m) <> sum(y))
   SELECT DISTINCT malzeme_id AS "malzemeId", 'toplam' AS neden FROM t UNION SELECT malzeme_id, 'hareket' FROM o ORDER BY 1, 2`);
export const payliIsler = (db: Db): Promise<{ malzemeId: number; emirId: number }[]> => db.sorgu(
  `SELECT DISTINCT p.malzeme_id AS "malzemeId", p.uretim_emri_id AS "emirId" FROM stok_pay p JOIN stok_pay_acilis a ON a.malzeme_id = p.malzeme_id AND a.kapanis IS NULL WHERE p.uretim_emri_id IS NOT NULL ORDER BY 1, 2`);
// Malzemenin son kapanış nedeni; hiç açılmamışsa ya da ayarla kapanmışsa null.
export const sonKapanislar = (db: Db, malzemeler: readonly number[]): Promise<{ neden: string | null; sayi: number }[]> => db.sorgu(
  `SELECT NULLIF(k.neden, 'ayar') AS neden, count(*)::int AS sayi FROM unnest($1::int[]) AS m(id)
     LEFT JOIN LATERAL (SELECT a.kapanis_nedeni AS neden FROM stok_pay_acilis a WHERE a.malzeme_id = m.id AND a.kapanis IS NOT NULL ORDER BY a.kapanis DESC, a.id DESC LIMIT 1) k ON true GROUP BY 1`, [malzemeler]);
// Son kapanışı hatayla olan malzemeler ve nedeni.
export const hataylaKapananlar = (db: Db, malzemeler: readonly number[]): Promise<{ malzemeId: number; ayrinti: string | null }[]> => db.sorgu(
  `SELECT m.id AS "malzemeId", k.ayrinti FROM unnest($1::int[]) AS m(id)
     JOIN LATERAL (SELECT a.kapanis_nedeni AS neden, a.kapanis_ayrintisi AS ayrinti FROM stok_pay_acilis a WHERE a.malzeme_id = m.id AND a.kapanis IS NOT NULL ORDER BY a.kapanis DESC, a.id DESC LIMIT 1) k ON k.neden = 'hata' ORDER BY 1`, [malzemeler]);
export const payYerAdlari = async (db: Db, konumlar: readonly number[], partiler: readonly number[]): Promise<{ konum: Map<number, string>; lot: Map<number, string> }> => {
  const l = await db.sorgu<{ tur: string; id: number; ad: string }>(
    `SELECT 'konum' AS tur, id, kod AS ad FROM stok_konum WHERE id = ANY($1::int[]) UNION ALL SELECT 'lot', id::int, lot_no FROM stok_parti WHERE id = ANY($2::bigint[])`, [konumlar, partiler]);
  const al = (tur: string): Map<number, string> => new Map(l.filter((x) => x.tur === tur).map((x) => [x.id, x.ad]));
  return { konum: al('konum'), lot: al('lot') };
};

// Başka işlem kapatıyorsa beklemez, false döner.
export const payKapat = async (db: Db, malzemeId: number, neden: 'hata' | 'kilit' | 'eski-geri-alma', ayrinti: string | null = null): Promise<boolean> =>
  (await db.tek<{ k: boolean }>('SELECT stok_pay_kapat($1, $2, $3) AS k', [malzemeId, neden, ayrinti]))!.k;
