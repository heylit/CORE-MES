import { AILE, AYAK, YER } from '../ortak-sql.ts';
import { kural } from '../kural.ts';

// Üretim alanındaki her satırda (istasyon, fason, yolda, ara alan) emrin bıraktığından fazla aldığı miktar, orada duran emirsiz
// parçadan karşılanabilir. Karşılanamıyorsa başka emrin parçası gitmiştir. Raf ve depo dışarıdadır: orada parça emre ayrılana kadar
// kimsenin değildir. Kullanımdan önce kapanmış emrin artığı da kimsenin değildir; kapanış sonraysa parça alındığında sahibi vardı. Onaylı eksi başkasının parçası değildir, K1 bakar.
export default kural({
  no: 'K6', ad: 'Hiçbir hareket başka emrin parçasını kullanmaz', an: 'her-adim', dayanak: '4700, 4758',
  async kos(vt) {
    const satirlar = await vt.sorgu<{ yer: string; emir: string; alinan: string; birakilan: string; emirsiz: string }>(`
      WITH RECURSIVE ${AILE}, ${AYAK},
      net AS (
        SELECT a.malzeme_id, a.konum_id, a.parti_id, a.statu_id, f.ana_id, sum(a.miktar) AS miktar,
          sum(a.miktar) FILTER (WHERE a.miktar > 0) AS giren, -sum(a.miktar) FILTER (WHERE a.miktar < 0) AS cikan,
          max(h.zaman) FILTER (WHERE a.miktar < 0) AS son_cikis,
          (SELECT CASE e.durum WHEN 'bitti' THEN e.bitis WHEN 'iptal' THEN e.iptal END FROM uretim_emri e WHERE e.id = f.ana_id) AS kapanis
        FROM ayak a JOIN stok_hareketi h ON h.id = a.hareket_id JOIN stok_konum k ON k.id = a.konum_id LEFT JOIN aile f ON f.emir_id = a.uretim_emri_id
        WHERE k.tur IN ('istasyon', 'fason', 'yolda', 'ara_alan') AND NOT a.onayli_eksi
        GROUP BY 1, 2, 3, 4, 5
      ),
      satir AS (
        SELECT n.malzeme_id, n.konum_id, n.parti_id, n.statu_id, COALESCE(sum(n.miktar) FILTER (WHERE n.ana_id IS NULL OR (n.miktar > 0 AND n.kapanis <= x.son_cikis)), 0) AS emirsiz,
          COALESCE(sum(n.miktar) FILTER (WHERE n.ana_id IS NOT NULL AND n.miktar < 0), 0) AS asan
        FROM net n LEFT JOIN LATERAL (SELECT max(y.son_cikis) AS son_cikis FROM net y WHERE y.ana_id IS NOT NULL AND y.miktar < 0 AND y.malzeme_id = n.malzeme_id
          AND y.konum_id = n.konum_id AND y.parti_id IS NOT DISTINCT FROM n.parti_id AND y.statu_id IS NOT DISTINCT FROM n.statu_id) x ON true
        GROUP BY 1, 2, 3, 4
      )
      SELECT ${YER('n')} AS yer, (SELECT e.emir_no FROM uretim_emri e WHERE e.id = n.ana_id) AS emir,
        COALESCE(n.cikan, 0)::text AS alinan, COALESCE(n.giren, 0)::text AS birakilan, greatest(s.emirsiz, 0)::text AS emirsiz
      FROM satir s JOIN net n ON n.malzeme_id = s.malzeme_id AND n.konum_id = s.konum_id AND n.parti_id IS NOT DISTINCT FROM s.parti_id
        AND n.statu_id IS NOT DISTINCT FROM s.statu_id AND n.ana_id IS NOT NULL AND n.miktar < 0
      WHERE s.emirsiz + s.asan < 0 ORDER BY 1, 2`);
    const [say] = await vt.sorgu<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi WHERE uretim_emri_id IS NOT NULL AND kaynak_konum_id IS NOT NULL');
    return {
      denetlenen: say?.n ?? 0, birim: 'emirli çıkış',
      bulgular: satirlar.map((s) => ({ yer: `${s.yer}, emir ${s.emir}`, beklenen: `en çok ${s.birakilan} (kendi parçası) + ${s.emirsiz} (emirsiz)`, gelen: s.alinan })),
    };
  },
});
