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
