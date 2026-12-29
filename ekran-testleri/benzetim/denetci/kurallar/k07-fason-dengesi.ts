import { AILE, AYAK } from '../ortak-sql.ts';
import { kural } from '../kural.ts';

// İki ayrı kayıt aynı sayıyı vermelidir: emrin fason hareketleri (adet) ile firmanın fason ve yolda konumlarındaki stok.
// Firmada kalan = gönderilen - dönen sağlam - firmada hurda; kayıp hurda alanına yazılır.
// Parçası firmadan firmaya geçen (aktarım) emir dışarıdadır: geçiş stok hareketi yazmaz.
// Ürün, yerinde parça yokken de gidişi kabul eder ve olanı taşır. Gidiş anında önceki operasyondan çıkmış, yola ya da başka kola
// ayrılmamış parça yetmiyorsa eksik kalan kadar az parça hata değildir; parça oradayken gitmediyse hatadır (4757). Önceki operasyonun
// istasyonundan başka bir istasyona alınmış parça gidişin kaynağı değildir: ürün onu taşımaz ve gönderene söyler.
export default kural({
  no: 'K7', ad: 'Fasonda gönderilen = dönen + firmada hurda + kayıp + firmada kalan', an: 'her-adim', dayanak: '4757',
  async kos(vt) {
    const satirlar = await vt.sorgu<{ emir: string; op: number; gonderilen: number; donen: number; hurda: number; beklenen: string; firmada: string; parcasiz: number; malzeme: string | null }>(`
      WITH RECURSIVE ${AILE}, ${AYAK},
      is_kaydi AS (
        SELECT f.is_emri_id, sum(f.adet) FILTER (WHERE f.yon = 'gidis') AS gonderilen, COALESCE(sum(f.adet) FILTER (WHERE f.yon = 'donus'), 0) AS donen,
          COALESCE(sum(f.hurda_adet) FILTER (WHERE f.yon = 'donus'), 0) AS hurda
        FROM uretim_emirleri_fason_hareketi f WHERE f.is_emri_id IS NOT NULL GROUP BY 1
      ),
      aktarimli AS (
        SELECT a.ana_id FROM uretim_emirleri_fason_aktarimi t JOIN uretim_emirleri_is_emri i ON i.id = t.is_emri_id JOIN aile a ON a.emir_id = i.uretim_emri_id
      ),
      emirde AS (
        SELECT a.ana_id, min(i.op_no) AS op, sum(k.gonderilen) AS gonderilen, sum(k.donen) AS donen, sum(k.hurda) AS hurda
        FROM is_kaydi k JOIN uretim_emirleri_is_emri i ON i.id = k.is_emri_id JOIN aile a ON a.emir_id = i.uretim_emri_id
        WHERE a.ana_id NOT IN (SELECT ana_id FROM aktarimli) GROUP BY 1
      ),
      -- op: malzemenin işe girdiği operasyon; kendi kartı (ürün) bütün malzemelerin yerine geçer, op'u yoktur.
      parca_basi AS (
        SELECT a.ana_id, b.malzeme_no, max(b.miktar) AS miktar, min(i.op_no) AS op FROM uretim_emirleri_is_emri_bileseni b
          JOIN uretim_emirleri_is_emri i ON i.id = b.is_emri_id JOIN aile a ON a.emir_id = i.uretim_emri_id GROUP BY 1, 2
        UNION
        SELECT a.ana_id, e.malzeme_no, 1, NULL FROM uretim_emri e JOIN aile a ON a.emir_id = e.id WHERE e.malzeme_no IS NOT NULL
      ),
      firmada AS (
        SELECT f.ana_id, p.malzeme_no, p.op, sum(y.miktar / p.miktar) AS adet FROM ayak y JOIN stok_konum k ON k.id = y.konum_id AND k.tur IN ('fason', 'yolda')
          JOIN aile f ON f.emir_id = y.uretim_emri_id JOIN parca_basi p ON p.ana_id = f.ana_id AND p.malzeme_no = y.malzeme_id GROUP BY 1, 2, 3
      ),
      -- Bir parça bütün malzemeleriyle gider: her malzeme kendi başına gönderilen adedi verir, malzemeler birbirine eklenmez.
      malzeme_adedi AS (
        SELECT m.ana_id, m.malzeme_no, m.op, m.adet + COALESCE((SELECT sum(u.adet) FROM firmada u WHERE u.ana_id = m.ana_id AND u.op IS NULL), 0) AS adet,
          COALESCE((SELECT sum(k.gonderilen - k.donen - k.hurda) FROM is_kaydi k JOIN uretim_emirleri_is_emri i ON i.id = k.is_emri_id JOIN aile a ON a.emir_id = i.uretim_emri_id
            WHERE a.ana_id = m.ana_id AND i.op_no >= m.op), 0) AS beklenen
        FROM firmada m WHERE m.op IS NOT NULL
        UNION ALL
        SELECT u.ana_id, u.malzeme_no, u.op, u.adet, x.gonderilen - x.donen - x.hurda FROM firmada u JOIN emirde x ON x.ana_id = u.ana_id
        WHERE u.op IS NULL AND NOT EXISTS (SELECT FROM firmada m WHERE m.ana_id = u.ana_id AND m.op IS NOT NULL)
      ),
      gidis_kaydi AS (
        SELECT f.id, f.zaman, a.ana_id, i.uretim_emri_id, f.adet + COALESCE((SELECT sum(t.adet) FROM uretim_emirleri_fason_hareketi t WHERE t.ters_hareket_id = f.id), 0) AS adet,
          (SELECT max(o.op_no) FROM uretim_emirleri_is_emri o JOIN aile x ON x.emir_id = o.uretim_emri_id WHERE x.ana_id = a.ana_id AND o.tur = 'rota' AND o.op_no < i.op_no) AS onceki_op
        FROM uretim_emirleri_fason_hareketi f JOIN uretim_emirleri_is_emri i ON i.id = f.is_emri_id JOIN aile a ON a.emir_id = i.uretim_emri_id
        WHERE f.yon = 'gidis' AND f.ters_hareket_id IS NULL
      ),
      -- an: taşımanın saati. Taşıma işlemin başıyla, gidiş kaydı biraz sonraki saatle yazılır; gidişin kendi taşıdığı parça gidişten önce yerindeydi.
      gidis AS (
        SELECT g.*, LEAST(g.zaman, (SELECT min(h.zaman) FROM stok_hareketi h WHERE h.uretim_emri_id = g.uretim_emri_id AND h.aciklama LIKE '%· gidis ' || g.id)) AS an
        FROM gidis_kaydi g
      ),
      giden_statu AS (
        SELECT DISTINCT g.id, s.id AS statu_id FROM gidis g JOIN aile x ON x.ana_id = g.ana_id JOIN uretim_emirleri_is_emri o ON o.uretim_emri_id = x.emir_id AND o.op_no = g.onceki_op
          JOIN recete_rota_statu s ON s.operasyon_id = o.operasyon_id
      ),
      -- Gidişten önce ailenin elinde: önceki operasyonun statüsündeki parça, statüsü yoksa ailenin ürettiği kart.
      yerinde AS (
        SELECT g.id, y.malzeme_id, y.uretim_emri_id, y.statu_id, sum(y.miktar) AS miktar
        FROM gidis g JOIN aile f ON f.ana_id = g.ana_id JOIN ayak y ON y.uretim_emri_id = f.emir_id JOIN stok_hareketi h ON h.id = y.hareket_id AND h.zaman < g.an
          JOIN stok_konum k ON k.id = y.konum_id AND k.tur NOT IN ('fason', 'yolda')
        WHERE y.kalite IN ('serbest', 'sartli') AND (k.tur <> 'istasyon' OR k.istasyon_id IN (SELECT o.istasyon_id FROM uretim_emirleri_is_emri o JOIN aile x ON x.emir_id = o.uretim_emri_id
            WHERE x.ana_id = g.ana_id AND o.op_no = g.onceki_op))
          AND (y.statu_id IN (SELECT s.statu_id FROM giden_statu s WHERE s.id = g.id)
          OR (y.statu_id IS NULL AND EXISTS (SELECT FROM stok_hareketi u JOIN aile z ON z.emir_id = u.uretim_emri_id WHERE z.ana_id = g.ana_id AND u.malzeme_id = y.malzeme_id AND u.giris_kaynagi = 'uretim')))
        GROUP BY 1, 2, 3, 4
      ),
      ayrilmis AS (
        SELECT g.id, t.malzeme_id, t.miktar FROM gidis g JOIN stok_teslim t ON t.gonderim < g.an AND (t.kapanis IS NULL OR t.kapanis >= g.an) JOIN aile f ON f.emir_id = t.uretim_emri_id AND f.ana_id = g.ana_id
        WHERE t.statu_id IN (SELECT s.statu_id FROM giden_statu s WHERE s.id = g.id)
        UNION ALL
        SELECT p.id, p.malzeme_id, greatest(0, p.miktar + COALESCE((SELECT sum(y.miktar) FROM yerinde y
          WHERE y.id = p.id AND y.uretim_emri_id = p.uretim_emri_id AND y.malzeme_id = p.malzeme_id AND y.statu_id = p.statu_id), 0))
        FROM (SELECT g.id, r.malzeme_id, r.statu_id, r.uretim_emri_id, sum(CASE r.tur WHEN 'ayir' THEN r.miktar ELSE -r.miktar END) AS miktar
          FROM gidis g JOIN aile f ON f.ana_id = g.ana_id AND f.emir_id NOT IN (g.ana_id, g.uretim_emri_id) JOIN stok_rezerve_kaydi r ON r.uretim_emri_id = f.emir_id AND r.zaman < g.an
          WHERE r.statu_id IN (SELECT s.statu_id FROM giden_statu s WHERE s.id = g.id) GROUP BY 1, 2, 3, 4) p
      ),
      parcasiz AS (
        SELECT g.ana_id, sum(greatest(0, g.adet - greatest(0, floor(COALESCE((SELECT COALESCE(min(m.adet) FILTER (WHERE NOT m.urun), 0) + COALESCE(sum(m.adet) FILTER (WHERE m.urun), 0) FROM (
          SELECT p.malzeme_no, p.op IS NULL AS urun, sum(b.miktar / p.miktar) AS adet FROM (
            SELECT y.malzeme_id, y.miktar FROM yerinde y WHERE y.id = g.id UNION ALL SELECT x.malzeme_id, -x.miktar FROM ayrilmis x WHERE x.id = g.id) b
            JOIN parca_basi p ON p.ana_id = g.ana_id AND p.malzeme_no = b.malzeme_id GROUP BY 1, 2) m), 0))))) AS adet
        FROM gidis g WHERE g.adet > 0 AND EXISTS (SELECT FROM giden_statu s WHERE s.id = g.id) GROUP BY 1
      )
      SELECT (SELECT e.emir_no FROM uretim_emri e WHERE e.id = x.ana_id) AS emir, x.op, x.gonderilen::int AS gonderilen, x.donen::int AS donen, x.hurda::int AS hurda,
        COALESCE(m.beklenen, x.gonderilen - x.donen - x.hurda)::text AS beklenen, round(COALESCE(m.adet, 0), 3)::float8::text AS firmada, COALESCE(z.adet, 0)::int AS parcasiz,
        CASE WHEN count(*) OVER (PARTITION BY x.ana_id) > 1 THEN (SELECT COALESCE(c.stok_kodu, c.no::text) FROM malzeme_katalog_karti c WHERE c.no = m.malzeme_no) END AS malzeme
      FROM emirde x LEFT JOIN malzeme_adedi m ON m.ana_id = x.ana_id LEFT JOIN parcasiz z ON z.ana_id = x.ana_id ORDER BY 1, m.malzeme_no`);
    const uyar = (s: (typeof satirlar)[number]): boolean => Number(s.firmada) <= Number(s.beklenen) && Number(s.firmada) >= Math.max(0, Number(s.beklenen) - s.parcasiz);
    const eksik = satirlar.filter((s) => uyar(s) && Number(s.firmada) !== Number(s.beklenen));
    return {
      denetlenen: new Set(satirlar.map((s) => s.emir)).size, birim: 'fasonlu emir',
      bulgular: satirlar.filter((s) => !uyar(s)).map((s) => ({
        yer: `emir ${s.emir}, OP ${String(s.op)}${s.malzeme === null ? '' : `, ${s.malzeme}`}`,
        beklenen: `firmada ${s.beklenen} adet (gönderilen ${String(s.gonderilen)}, dönen ${String(s.donen)}, hurda ${String(s.hurda)})`, gelen: `${s.firmada} adet`,
      })),
      notlar: eksik.length === 0 ? [] : [`${String(new Set(eksik.map((s) => s.emir)).size)} emirde fasona gönderilen adet kadar parça yerinde yoktu; giden parça eksik, kayıt duruyor`],
    };
  },
});
