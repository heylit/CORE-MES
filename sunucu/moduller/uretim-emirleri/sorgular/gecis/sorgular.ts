import type { Db } from '#cekirdek/db.ts';
import type { GecisSayimi } from '../../adim-gecisi-kurallar.ts';
import { HATALI_KOLU } from '../ortak/sorgular.ts';

// 5386: kolun parçasının döndüğü emir: katıldığı, katılmadıysa katılacağı üst emir. Kendi başına biten parti kimseye dönmez.
const DONDUGU = (k: string) => `COALESCE(${k}.birlestigi_emir_id, CASE WHEN ${k}.birlesme_op_no IS NOT NULL AND ${k}.durum NOT IN ('bitti', 'iptal') THEN ${k}.ust_emir_id END)`;
const CARPAN = (i: string) => `COALESCE((SELECT d.adet_carpani FROM uretim_emirleri_is_emri_dali d WHERE d.is_emri_id = ${i}.id), 1)`;
// Kol döndüğü emirle tek hesapta yürür: yaptığı her adım orada da varsa. Yoksa (rework, ek adım), adedi parçaysa ya da hatalı parçanın koluysa hesabı
// ayrıdır, getirdiği parça dışarıdan gelmiş sayılır.
const AYNI_HESAPTA = (k: string) => `${k}.parca_emir_id IS NULL AND NOT ${HATALI_KOLU(k)} AND NOT EXISTS (
      SELECT 1 FROM uretim_emirleri_is_emri a WHERE a.uretim_emri_id = ${k}.id
         AND (a.durum IN ('calisiyor', 'tamam') OR EXISTS (SELECT 1 FROM uretim_sayimi x WHERE x.is_emri_id = a.id))
         AND NOT EXISTS (SELECT 1 FROM uretim_emirleri_is_emri b WHERE b.uretim_emri_id = ${DONDUGU(k)} AND a.tur = 'rota' AND b.tur = 'rota'
                            AND b.op_no = a.op_no AND b.operasyon_tipi_id = a.operasyon_tipi_id AND ${CARPAN('b')} = ${CARPAN('a')}))`;
// Verilen emirlerden hesabın köküne, adım adım.
const KOKE_DOGRU = (idler: string) => `yukari(emir, id, n) AS (
     SELECT x.id, x.id, 0 FROM unnest(${idler}::int[]) x(id)
     UNION ALL
     SELECT y.emir, ${DONDUGU('k')}, y.n + 1 FROM yukari y JOIN uretim_emri k ON k.id = y.id
      WHERE y.n < 20 AND ${DONDUGU('k')} IS NOT NULL AND ${AYNI_HESAPTA('k')})`;
// Verilen emirlerin hesaplarındaki bütün emirler; kökte n sıfırdır.
export const HESAP = (idler: string) => `${KOKE_DOGRU(idler)}, hesap(id, kok, n) AS (
     SELECT x.id, x.id, 0 FROM (SELECT DISTINCT ON (y.emir) y.id FROM yukari y ORDER BY y.emir, y.n DESC) x
     UNION
     SELECT k.id, h.kok, h.n + 1 FROM hesap h JOIN uretim_emri k ON k.ust_emir_id = h.id OR k.birlestigi_emir_id = h.id
      WHERE ${DONDUGU('k')} = h.id AND ${AYNI_HESAPTA('k')})`;

// katildi: kolun katıldığı an (sn). Kök önde, kol döndüğünden sonra.
export interface HesapEmri { id: number; dondugu: number | null; katildi: number | null }
// an: satırın yazıldığı an (sn). emirler: hesapta birden çok emir varsa hepsi, her satırda aynı.
export interface GecisSatiri extends GecisSayimi { an: number; emirler: HesapEmri[] | null }
// 5401: emrin hesabındaki bütün adım sayımları, kayıt sırasıyla. Hiçbir adımda karar bekleyen (verilmisler: beklemiş olan) ya da kararla reddedilen
// yoksa boş döner; kararsiz: her işte okunur. sayimda: emrin son satırından sonrakiler (o anda sayan öteki parti) gelmez.
export const gecisSayimlari = (db: Db, emirId: number, g: { verilmisler: boolean; sayimda: boolean; kararsiz: boolean }): Promise<GecisSatiri[]> => db.sorgu(
  `WITH RECURSIVE ${HESAP('ARRAY[$1]')}, satir AS (
     SELECT s.* FROM uretim_sayimi s WHERE s.emir_id = ANY(ARRAY(SELECT h.id FROM hesap h)) AND s.is_emri_id IS NOT NULL
        AND (NOT $3 OR s.id <= (SELECT max(b.id) FROM uretim_sayimi b WHERE b.emir_id = $1)))
   SELECT is_emri_id AS "isEmriId", tur, adet, refakat_partisi_id AS kart, karar_zamani IS NOT NULL AS karar, ayirma_id AS "ayirmaId",
          extract(epoch FROM GREATEST(zaman, karar_zamani))::float8 AS an,
          (SELECT json_agg(json_build_object('id', k.id, 'dondugu', ${DONDUGU('k')}, 'katildi', CASE WHEN k.birlestigi_emir_id IS NOT NULL THEN extract(epoch FROM k.iptal) END) ORDER BY h.n, k.id)
             FROM hesap h JOIN uretim_emri k ON k.id = h.id HAVING count(*) > 1) AS emirler
     FROM satir
    WHERE $4 OR (SELECT COALESCE(sum(adet) FILTER (WHERE tur = 'karar_bekliyor'), 0) > 0 OR COALESCE(bool_or(tur = 'red' AND duzeltme OR $2 AND tur = 'karar_bekliyor'), false) FROM satir)
    ORDER BY id`, [emirId, g.verilmisler, g.sayimda, g.kararsiz]);

// Hesabı başka emrin altında yürüyen emirler ve hesabın kökü.
export const hesapKokleriGetir = (db: Db, emirIdleri: readonly number[]): Promise<{ id: number; kok: number }[]> => db.sorgu(
  `WITH RECURSIVE ${KOKE_DOGRU('$1')}
   SELECT x.id, x.kok FROM (SELECT DISTINCT ON (y.emir) y.emir AS id, y.id AS kok FROM yukari y ORDER BY y.emir, y.n DESC) x WHERE x.kok <> x.id`, [[...emirIdleri]]);

// Verilen emirlerden, hesabında ya da katılmış bir kolunda karar bekleyen parça kalanlar.
export const karariBeklenenler = async (db: Db, emirIdleri: readonly number[]): Promise<number[]> => (await db.sorgu<{ id: number }>(
  `WITH RECURSIVE ${HESAP('$1')}, birim(emir, id) AS (
     SELECT y.emir, h.id FROM yukari y JOIN hesap h ON h.kok = y.id
     UNION
     SELECT b.emir, k.id FROM birim b JOIN uretim_emri k ON k.birlestigi_emir_id = b.id)
   SELECT b.emir AS id FROM birim b JOIN uretim_sayimi s ON s.emir_id = b.id AND s.tur = 'karar_bekliyor' GROUP BY b.emir HAVING sum(s.adet) > 0`, [[...emirIdleri]])).map((x) => x.id);

// Karar, emrin hesabındaki bütün emirleri birlikte, kimlik sırasıyla kilitler (ustleriyle: üst emirlerini de). Kilit beklenirken hesap değişmiş olabilir:
// içinde kilitsiz emir kalmayana dek yinelenir. Yalnız kendi hesabı olan emirde tek sorgudur; o arada açılan kolun sayımı üstünün kilidini bekler.
// Emir yoksa false.
export async function hesabiKilitle(db: Db, emirId: number, { ustleriyle = false } = {}): Promise<boolean> {
  for (let once: readonly number[] = []; ;) {
    const kilitli = await db.sorgu<{ id: number; dondugu: number | null }>(
      `WITH RECURSIVE ${HESAP('ARRAY[$1]')}, ust(id) AS (
         SELECT e.ust_emir_id FROM uretim_emri e WHERE e.id = $1 AND $2
         UNION
         SELECT e.ust_emir_id FROM ust JOIN uretim_emri e ON e.id = ust.id WHERE e.ust_emir_id IS NOT NULL)
       SELECT e.id, ${DONDUGU('e')} AS dondugu FROM uretim_emri e WHERE e.id IN (SELECT h.id FROM hesap h) OR e.id IN (SELECT u.id FROM ust u) ORDER BY e.id FOR UPDATE`, [emirId, ustleriyle]);
    const idler = kilitli.map((x) => x.id);
    if (idler.every((id) => once.includes(id)) || (kilitli.length === 1 && kilitli[0]!.dondugu === null)) return idler.length > 0;
    once = idler;
  }
}
