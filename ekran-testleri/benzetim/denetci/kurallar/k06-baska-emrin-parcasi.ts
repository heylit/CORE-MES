import { AILE, AYAK, YER } from '../ortak-sql.ts';
import { kural } from '../kural.ts';

// Üretim alanındaki her satırda (istasyon, fason, yolda, ara alan) emrin bıraktığından fazla aldığı miktar, orada duran emirsiz
// parçadan karşılanabilir. Karşılanamıyorsa başka emrin parçası gitmiştir. Raf ve depo dışarıdadır: orada parça emre ayrılana kadar
// kimsenin değildir. Kapanmış emrin artığı da kimsenin değildir, ama yalnız kapanışından sonraki net alım kadar: önce alınan parçanın o gün sahibi
// vardı, sonradan yapılan başka çıkış bunu örtmez. Onaylı eksi başkasının parçası değildir, K1 bakar. Başka iş için getirilmiş hammaddeyi kişi
// uyarıyı onaylayarak da gönderebilir (5279); o teslimin notu parçanın kimin olduğunu yazar, geri alınması da onunla birlikte sayılmaz.
// Uyarı istasyonun toplamına bakar: işin payını aynı istasyondaki başka lotun emirsiz parçası karşılıyorsa hammadde sorulmadan gider.
export default kural({
  no: 'K6', ad: 'Hiçbir hareket başka emrin parçasını kullanmaz', an: 'her-adim', dayanak: '4700, 4758, 5279',
  async kos(vt) {
    const satirlar = await vt.sorgu<{ yer: string; emir: string; alinan: string; birakilan: string; emirsiz: string }>(`
      WITH RECURSIVE ${AILE}, ${AYAK},
      hareket AS (
        SELECT a.malzeme_id, a.konum_id, a.parti_id, a.statu_id, f.ana_id, a.miktar, h.zaman,
          a.statu_id IS NULL AND EXISTS (SELECT FROM stok_teslim t WHERE t.hareket_id = COALESCE(h.geri_alinan_id, h.id) AND t.kaynak_konum_id = a.konum_id) AS gonderim
        FROM ayak a JOIN stok_hareketi h ON h.id = a.hareket_id JOIN stok_konum k ON k.id = a.konum_id LEFT JOIN aile f ON f.emir_id = a.uretim_emri_id
        WHERE k.tur IN ('istasyon', 'fason', 'yolda', 'ara_alan') AND NOT a.onayli_eksi
          AND NOT (a.statu_id IS NULL AND EXISTS (SELECT FROM stok_teslim t WHERE t.hareket_id = COALESCE(h.geri_alinan_id, h.id) AND t.kaynak_konum_id = a.konum_id
            AND t.aciklama ~ '^[^·]+ için getirilmişti( ·|$)'))
      ),
      net AS (
        SELECT x.malzeme_id, x.konum_id, x.parti_id, x.statu_id, x.ana_id, sum(x.miktar) AS miktar,
          sum(x.miktar) FILTER (WHERE x.miktar > 0) AS giren, -sum(x.miktar) FILTER (WHERE x.miktar < 0) AS cikan,
          COALESCE(-sum(x.miktar) FILTER (WHERE x.gonderim), 0) AS gonderilen,
          (SELECT CASE e.durum WHEN 'bitti' THEN e.bitis WHEN 'iptal' THEN e.iptal END FROM uretim_emri e WHERE e.id = x.ana_id) AS kapanis
        FROM hareket x GROUP BY 1, 2, 3, 4, 5
      ),
      -- Kapanmış emrin artığı; alinan: başka emirlerin bu kapanıştan sonra kendi getirdiğinden fazla aldığı.
      artik AS (
        SELECT n.malzeme_id, n.konum_id, n.parti_id, n.statu_id, n.kapanis, sum(n.miktar) AS miktar,
          (SELECT COALESCE(sum(LEAST(-y.miktar, GREATEST(0, (SELECT -sum(z.miktar) FROM hareket z WHERE z.ana_id = y.ana_id AND z.zaman >= n.kapanis AND z.malzeme_id = y.malzeme_id
              AND z.konum_id = y.konum_id AND z.parti_id IS NOT DISTINCT FROM y.parti_id AND z.statu_id IS NOT DISTINCT FROM y.statu_id)))), 0)
            FROM net y WHERE y.ana_id IS NOT NULL AND y.miktar < 0 AND y.malzeme_id = n.malzeme_id AND y.konum_id = n.konum_id
              AND y.parti_id IS NOT DISTINCT FROM n.parti_id AND y.statu_id IS NOT DISTINCT FROM n.statu_id) AS alinan
        FROM net n WHERE n.ana_id IS NOT NULL AND n.miktar > 0 AND n.kapanis IS NOT NULL GROUP BY 1, 2, 3, 4, 5
      ),
      -- Geç kapananın artığı yalnız daha sonraki alımı karşılar: her kapanışta, öncekilerin artığı ile o andan sonraki alımın toplamı sınırdır.
      sahipsiz AS (
        SELECT malzeme_id, konum_id, parti_id, statu_id, LEAST(sum(miktar), min(onceki + alinan)) AS miktar
        FROM (SELECT x.*, COALESCE(sum(x.miktar) OVER (PARTITION BY x.malzeme_id, x.konum_id, x.parti_id, x.statu_id ORDER BY x.kapanis ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) AS onceki
          FROM artik x) x GROUP BY 1, 2, 3, 4
      ),
      -- Hammaddesi bütün lotlarda toplanınca kimsenin payı eksilmeyen istasyon.
      eksiksiz AS (
        SELECT malzeme_id, konum_id FROM (SELECT malzeme_id, konum_id, ana_id, sum(miktar) AS miktar FROM hareket WHERE statu_id IS NULL GROUP BY 1, 2, 3) x
        GROUP BY 1, 2 HAVING sum(LEAST(miktar, 0)) FILTER (WHERE ana_id IS NOT NULL) + COALESCE(sum(miktar) FILTER (WHERE ana_id IS NULL), 0) >= 0
      ),
      satir AS (
        SELECT n.malzeme_id, n.konum_id, n.parti_id, n.statu_id, COALESCE(sum(n.miktar) FILTER (WHERE n.ana_id IS NULL), 0) + COALESCE((SELECT x.miktar FROM sahipsiz x
            WHERE x.malzeme_id = n.malzeme_id AND x.konum_id = n.konum_id AND x.parti_id IS NOT DISTINCT FROM n.parti_id AND x.statu_id IS NOT DISTINCT FROM n.statu_id), 0) AS emirsiz,
          COALESCE(sum(n.miktar) FILTER (WHERE n.ana_id IS NOT NULL AND n.miktar < 0), 0)
          + COALESCE(sum(LEAST(-n.miktar, GREATEST(n.gonderilen, 0))) FILTER (WHERE n.ana_id IS NOT NULL AND n.miktar < 0 AND n.statu_id IS NULL
            AND (n.malzeme_id, n.konum_id) IN (SELECT malzeme_id, konum_id FROM eksiksiz)), 0) AS asan
        FROM net n GROUP BY 1, 2, 3, 4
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
