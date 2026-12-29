import { AILE, AYAK, YER } from '../ortak-sql.ts';
import { kural } from '../kural.ts';

interface Satir extends Record<string, unknown> { yer: string; beklenen: string; gelen: string }

// Emri kapanan isteğin kalanı istenmez; bitişi sonradan geri alınan emirde de kalan yoktur, o yüzden yalnız hiç kapanmamış emre bakılır.
const EMRI_ACIK = `(i.uretim_emri_id IS NULL OR EXISTS (SELECT FROM uretim_emri e WHERE e.id = i.uretim_emri_id AND e.durum IN ('planli', 'basladi') AND e.bitis IS NULL))`;

// Ayrılan yalnız depodan verilen malzemede bakılır, eldeki yalnız duran parçadır: onaylı eksi ayrılanı yerinden götürmez. Yarı mamulde bir iş
// parçası gelmeden sayınca eksisi öteki işin aynı satırda duran parçasıyla birleşir; orada her işin payını K5 denetler.
// Depocu bir isteği arabasında birkaç lottan toplar; birlikte çıkan satırlar tek gönderimdir, fazlası ürünün izniyle notlanır (kart 1413).
// Lotsuz parça yoldayken aynı işin saydığı o satırdan düşer, teslim alınınca alınandan yerine döner (5252): yoldakinden o kadarı eksik durabilir.
// Lotsuz yarı mamulde bir iş, parçası gelmeden "eksik" uyarısını geçerek sayarsa o satırı eksiye çeker; satır yoldaki parçanınkiyle ortaktır, parça
// gelince kapanır (5490). Düşülen, işin aynı satırdaki eksisidir ve onayla sayılan kadarını aşmaz: onaysız eksi ihlal kalır.
export default kural({
  no: 'K22', ad: 'İsteğin karşılanan ve kalan miktarı teslimleriyle birdir, istek iki kez gönderilmez, yoldaki parça yerinde durur', an: 'her-adim',
  dayanak: 'STK-T1, 1229, 4868, 4927, 5252, 5490',
  async kos(vt) {
    const [say] = await vt.sorgu<{ n: number }>("SELECT ((SELECT count(*) FROM stok_malzeme_istegi) + (SELECT count(*) FROM stok_teslim WHERE durum = 'yolda'))::int AS n");
    const giden = (d: string): string => `COALESCE((SELECT sum(CASE t.durum WHEN 'teslim' THEN t.alinan ELSE t.miktar END) FROM stok_teslim t WHERE t.istek_id = i.id AND t.durum IN (${d})), 0)`;
    const satirlar = await vt.sorgu<Satir>(`
      WITH RECURSIVE ${AILE},
      yolda AS (
        SELECT t.malzeme_id, t.kaynak_konum_id AS konum_id, t.parti_id, t.statu_id, t.kalite_durumu, f.ana_id, sum(t.miktar) AS miktar, min(t.gonderim) AS ilk
        FROM stok_teslim t LEFT JOIN aile f ON f.emir_id = t.uretim_emri_id WHERE t.durum = 'yolda' GROUP BY 1, 2, 3, 4, 5, 6
      ),
      yolda_sayili AS (
        SELECT y.*, CASE WHEN y.parti_id IS NULL AND y.kalite_durumu = 'serbest' THEN GREATEST(0, LEAST(y.miktar, (
            SELECT COALESCE(sum(CASE WHEN h.kaynak_konum_id = y.konum_id AND h.kaynak_statu_id IS NOT DISTINCT FROM y.statu_id THEN h.miktar ELSE -h.miktar END), 0)
            FROM stok_hareketi h JOIN aile f ON f.emir_id = h.uretim_emri_id
            WHERE f.ana_id = y.ana_id AND h.malzeme_id = y.malzeme_id AND h.parti_id IS NULL AND h.zaman > y.ilk
              AND ((h.kaynak_konum_id = y.konum_id AND h.kaynak_statu_id IS NOT DISTINCT FROM y.statu_id AND COALESCE(h.kaynak_kalite_durumu, 'serbest') = 'serbest'
                  AND ((h.tur = 'cikis' AND h.cikis_nedeni IN ('uretime_sarf', 'fire') AND NOT EXISTS (SELECT FROM stok_hareketi g WHERE g.geri_alinan_id = h.id))
                    OR (h.tur = 'transfer' AND h.hedef_statu_id IS DISTINCT FROM h.kaynak_statu_id)))
                OR (h.tur = 'transfer' AND h.hedef_konum_id = y.konum_id AND h.hedef_statu_id IS NOT DISTINCT FROM y.statu_id
                  AND (h.kaynak_statu_id IS DISTINCT FROM h.hedef_statu_id OR h.aciklama LIKE '%eksiyi kapattı%')))))) ELSE 0 END AS sayilan
        FROM yolda y
      ),
      ${AYAK},
      pay AS (
        SELECT f.ana_id, a.malzeme_id, a.konum_id, a.statu_id, sum(a.miktar) AS miktar,
          sum(-a.miktar) FILTER (WHERE a.onayli_eksi AND NOT EXISTS (SELECT FROM stok_hareketi g WHERE g.geri_alinan_id = a.hareket_id)) AS onayli
        FROM ayak a JOIN aile f ON f.emir_id = a.uretim_emri_id
        WHERE a.parti_id IS NULL AND a.statu_id IS NOT NULL AND a.kalite = 'serbest' AND a.malzeme_id IN (SELECT malzeme_id FROM yolda WHERE parti_id IS NULL AND statu_id IS NOT NULL)
        GROUP BY 1, 2, 3, 4
      ),
      gelmemis AS (
        SELECT malzeme_id, konum_id, statu_id, sum(LEAST(-miktar, onayli)) AS miktar FROM pay WHERE miktar < 0 AND onayli > 0 GROUP BY 1, 2, 3
      )
      SELECT 'istek ' || i.no AS yer, 'karşılanan ' || ${giden("'teslim'")}::float8 AS beklenen, i.karsilanan::float8::text AS gelen FROM stok_malzeme_istegi i
        WHERE i.durum = 'teslim' AND EXISTS (SELECT FROM stok_teslim t WHERE t.istek_id = i.id AND t.durum = 'teslim') AND i.karsilanan <> ${giden("'teslim'")}
      UNION ALL
      SELECT 'istek ' || i.no, 'gönderilenin hepsi alındı, istek kapanır', i.durum FROM stok_malzeme_istegi i
        WHERE i.durum IN ('acik', 'stok_yok', 'hazirlaniyor') AND ${giden("'teslim'")} > 0 AND ${giden("'yolda'")} = 0
      UNION ALL
      SELECT 'istek ' || i.no, 'kalan ' || (i.miktar - i.karsilanan)::float8 || ' tek istekle açılır', count(k.id) || ' istek, toplam ' || COALESCE(sum(k.miktar), 0)::float8
        FROM stok_malzeme_istegi i LEFT JOIN stok_malzeme_istegi k ON k.kaynak_kimligi LIKE '%~k' || i.id
        WHERE i.durum = 'teslim' AND i.karsilanan < i.miktar AND ${EMRI_ACIK} GROUP BY i.id, i.no, i.miktar, i.karsilanan HAVING count(k.id) <> 1 OR sum(k.miktar) <> i.miktar - i.karsilanan
      UNION ALL
      SELECT 'istek ' || i.no, 'gönderilen istenene varınca yenisi çıkmaz: istenen ' || i.miktar::float8, 'son gönderimden önce ' || (${giden("'teslim', 'yolda'")} - s.miktar)::float8 || ' gitmiş'
        FROM stok_malzeme_istegi i JOIN LATERAL (SELECT sum(CASE t.durum WHEN 'teslim' THEN t.alinan ELSE t.miktar END) AS miktar FROM stok_teslim t
          WHERE t.istek_id = i.id AND t.durum IN ('teslim', 'yolda') GROUP BY t.gonderim ORDER BY t.gonderim DESC NULLS LAST LIMIT 1) s ON true
        WHERE ${giden("'teslim', 'yolda'")} - s.miktar >= i.miktar
      UNION ALL
      SELECT ${YER('y')}, 'yoldaki ' || y.yolda::float8 || CASE WHEN y.sayilan > 0 THEN ', yoldayken sayılan ' || y.sayilan::float8 || ' dışında' ELSE '' END
          || CASE WHEN g.miktar > 0 THEN ', parçası gelmeden sayılan ' || g.miktar::float8 || ' dışında' ELSE '' END || ' yerinde durur', COALESCE(b.miktar, 0)::float8::text FROM (
          SELECT malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, sum(miktar) AS yolda, sum(sayilan) AS sayilan FROM yolda_sayili GROUP BY 1, 2, 3, 4, 5) y
        LEFT JOIN stok_bakiye b ON b.malzeme_id = y.malzeme_id AND b.konum_id = y.konum_id AND b.parti_id IS NOT DISTINCT FROM y.parti_id AND b.statu_id IS NOT DISTINCT FROM y.statu_id AND b.kalite_durumu = y.kalite_durumu
        LEFT JOIN gelmemis g ON y.parti_id IS NULL AND y.kalite_durumu = 'serbest' AND g.malzeme_id = y.malzeme_id AND g.konum_id = y.konum_id AND g.statu_id = y.statu_id
        WHERE COALESCE(b.miktar, 0) < y.yolda - y.sayilan - COALESCE(g.miktar, 0)
      UNION ALL
      SELECT ${YER('r')}, 'ayrılan ' || r.ayrilan::float8 || ' eldekini aşmaz', r.eldeki::float8::text FROM (
          SELECT z.malzeme_id, NULL::int AS statu_id, NULL::int AS konum_id, NULL::bigint AS parti_id, sum(z.miktar) AS ayrilan,
            COALESCE((SELECT sum(b.miktar) FROM stok_bakiye b WHERE b.miktar > 0 AND b.malzeme_id = z.malzeme_id AND b.statu_id IS NULL), 0) AS eldeki
          FROM stok_rezerve z WHERE z.statu_id IS NULL GROUP BY 1) r WHERE r.ayrilan > r.eldeki
      ORDER BY 1, 2`);
    return { denetlenen: say?.n ?? 0, birim: 'istek ve teslim', bulgular: satirlar.map((x) => ({ yer: x.yer, beklenen: x.beklenen, gelen: x.gelen })) };
  },
});
