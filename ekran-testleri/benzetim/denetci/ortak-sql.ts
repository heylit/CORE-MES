// Kuralların paylaştığı sorgu parçaları. Hepsi "WITH RECURSIVE" sonrasına virgülle eklenir.

// Bölünen kol ve birleşen parti ana emrin ailesindendir: parça aile içinde el değiştirir, aileler arasında değiştirmez.
export const AILE = `
  aile_yolu AS (
    SELECT id AS emir_id, id AS ana_id, COALESCE(ust_emir_id, birlestigi_emir_id) AS ust, 0 AS derinlik FROM uretim_emri
    UNION ALL
    SELECT y.emir_id, e.id, COALESCE(e.ust_emir_id, e.birlestigi_emir_id), y.derinlik + 1 FROM aile_yolu y JOIN uretim_emri e ON e.id = y.ust WHERE y.derinlik < 20
  ),
  aile AS (SELECT DISTINCT ON (emir_id) emir_id, ana_id FROM aile_yolu ORDER BY emir_id, derinlik DESC)`;

// Her hareketin girdiği ve çıktığı stok satırı ayrı satır olur; miktar işaretlidir. Onaylı eksi ayrıca işaretlenir.
export const AYAK = `
  ayak AS (
    SELECT id AS hareket_id, malzeme_id, kaynak_konum_id AS konum_id, parti_id, kaynak_statu_id AS statu_id, COALESCE(kaynak_kalite_durumu, 'serbest') AS kalite,
      -miktar AS miktar, uretim_emri_id, is_emri_id, onayli_eksi FROM stok_hareketi WHERE kaynak_konum_id IS NOT NULL
    UNION ALL
    SELECT id, malzeme_id, hedef_konum_id, COALESCE(hedef_parti_id, parti_id), hedef_statu_id, COALESCE(hedef_kalite_durumu, 'serbest'),
      miktar, uretim_emri_id, is_emri_id, false FROM stok_hareketi WHERE hedef_konum_id IS NOT NULL
  )`;

// Stok satırının insanın bulabileceği adı.
export const YER = (t: string): string =>
  `concat_ws(', ', (SELECT COALESCE(m.stok_kodu, m.no::text) FROM malzeme_katalog_karti m WHERE m.no = ${t}.malzeme_id), (SELECT k.kod FROM stok_konum k WHERE k.id = ${t}.konum_id),
    'lot ' || (SELECT p.lot_no FROM stok_parti p WHERE p.id = ${t}.parti_id), 'statü ' || ${t}.statu_id)`;

// Operasyon başına parça sayımı, ana emir toplamında. İki defter ayrıdır: sayım (`uretim_sayimi`) ve ayrılan hatalı parça (`uretim_emirleri_hatali_kaydi`).
// Hatalı parça ayrıldığı operasyondan sayılır; kararı kalite adımına ayrıca sayım yazar, o satır ikinci kez sayılmaz (yalnız rota adımı okunur).
// Reworke giden parça operasyonda işlenmemiş sayılır: tekrar adımı onu yeniden sayar. Rework sırasında hurda olan parça operasyonun hurdasıdır.
// Kapsam: tek parçalı, dalsız emir. Eski sistemden girilen geçmiş sayım, devreye alınan ilk stok ve
// örnek verinin kaynaksız sayımı hareketsizdir; o ailenin stoğu sayımla tutmaz. Kaç emrin dışarıda kaldığını KAPSAM_DISI sayar.
export const OPERASYON = `
  kapsam AS (
    SELECT f.ana_id FROM aile f JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = f.emir_id
    GROUP BY 1
    HAVING count(*) FILTER (WHERE i.dugum IS NOT NULL OR i.stoga_yansiyan IS NOT NULL) = 0
      AND NOT EXISTS (SELECT FROM uretim_sayimi s JOIN aile y ON y.emir_id = s.emir_id WHERE y.ana_id = f.ana_id AND (s.kaynak = 'gecmis' OR s.kaynak IS NULL))
      AND NOT EXISTS (SELECT FROM uretim_emri e JOIN aile y ON y.emir_id = e.id WHERE y.ana_id = f.ana_id AND e.acilis_kaynagi = 'smartes')
  ),
  rota_isi AS (
    SELECT i.id, f.ana_id, i.op_no, i.operasyon_id, i.uretim_emri_id = f.ana_id AS anada, i.fason_firma_id IS NOT NULL OR i.fason_firmasiz AS fason, i.kontrol_disi
    FROM uretim_emirleri_is_emri i JOIN aile f ON f.emir_id = i.uretim_emri_id JOIN kapsam USING (ana_id) WHERE i.tur = 'rota'
  ),
  parca AS (
    SELECT r.ana_id, r.op_no, s.tur, s.adet FROM uretim_sayimi s JOIN rota_isi r ON r.id = s.is_emri_id
    UNION ALL
    SELECT r.ana_id, r.op_no, CASE h.karar WHEN 'kabul' THEN 'saglam' WHEN 'sartli_kabul' THEN 'saglam' WHEN 'hurda' THEN 'hurda' WHEN 'red' THEN 'kalite_red' WHEN 'rework' THEN 'rework'
        ELSE 'kalite_bekliyor' END, h.adet
    FROM uretim_emirleri_hatali_kaydi h JOIN rota_isi r ON r.id = h.is_emri_id WHERE h.iptal_zamani IS NULL
    UNION ALL
    SELECT r.ana_id, r.op_no, x.tur, x.adet FROM uretim_emirleri_hatali_kaydi h JOIN rota_isi r ON r.id = h.is_emri_id
      CROSS JOIN LATERAL (SELECT 'hurda' AS tur, s.adet FROM uretim_sayimi s WHERE s.is_emri_id = h.rework_is_emri_id AND s.tur = 'hurda'
        UNION ALL SELECT 'rework', -s.adet FROM uretim_sayimi s WHERE s.is_emri_id = h.rework_is_emri_id AND s.tur = 'hurda') x
    UNION ALL
    SELECT t.ana_id, t.op_no, 'rework', -s.adet FROM uretim_emirleri_hatali_kaydi h JOIN rota_isi r ON r.id = h.is_emri_id
      JOIN rota_isi t ON t.ana_id = r.ana_id AND t.op_no = r.op_no JOIN uretim_emirleri_is_emri ti ON ti.id = t.id AND ti.uretim_emri_id = h.hedef_emir_id
      JOIN uretim_sayimi s ON s.is_emri_id = t.id WHERE h.karar = 'rework' AND h.iptal_zamani IS NULL AND h.hedef_emir_id <> h.uretim_emri_id
  ),
  op AS (
    SELECT r.ana_id, r.op_no, max(r.operasyon_id) FILTER (WHERE r.anada) AS operasyon_id, bool_or(r.fason) AS fason, bool_or(r.kontrol_disi) AS kontrol_disi
    FROM rota_isi r GROUP BY 1, 2 HAVING bool_or(r.anada)
  ),
  op_sayi AS (
    SELECT o.*, x.* FROM op o CROSS JOIN LATERAL (
      SELECT COALESCE(sum(p.adet) FILTER (WHERE p.tur = 'saglam'), 0)::int AS saglam, COALESCE(sum(p.adet) FILTER (WHERE p.tur = 'hurda'), 0)::int AS hurda,
        COALESCE(sum(p.adet) FILTER (WHERE p.tur = 'karar_bekliyor'), 0)::int AS bekleyen, COALESCE(sum(p.adet) FILTER (WHERE p.tur = 'red'), 0)::int AS red,
        COALESCE(sum(p.adet) FILTER (WHERE p.tur = 'kalite_bekliyor'), 0)::int AS kalite_bekleyen, COALESCE(sum(p.adet) FILTER (WHERE p.tur = 'kalite_red'), 0)::int AS kalite_red,
        COALESCE(sum(p.adet) FILTER (WHERE p.tur = 'rework'), 0)::int AS rework
      FROM parca p WHERE p.ana_id = o.ana_id AND p.op_no = o.op_no) x
  )`;


export const KAPSAM_DISI = `WITH RECURSIVE ${AILE}, ${OPERASYON}
  SELECT count(DISTINCT f.ana_id)::int AS n FROM aile f JOIN uretim_sayimi s ON s.emir_id = f.emir_id WHERE f.ana_id NOT IN (SELECT ana_id FROM kapsam)`;
