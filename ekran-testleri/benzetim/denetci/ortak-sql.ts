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

// Stok satırında kişinin onayıyla yazılan eksi: emre bağlı olmayan çıkış ve onayla gönderilen fazla fason (STK-5051a). Sonradan azaltılan fason
// gidişi izinden düşer. kosul, hareketi (h) emre göre daraltır.
export const ONAYLI_EKSI = (t: string, kalite: string, kosul = 'true'): string => `GREATEST(COALESCE((SELECT sum(h.miktar) FROM stok_hareketi h
      WHERE h.onayli_eksi AND (h.uretim_emri_id IS NULL OR (h.tur = 'transfer' AND h.aciklama LIKE 'Fason gönderimi%')) AND h.malzeme_id = ${t}.malzeme_id AND h.kaynak_konum_id = ${t}.konum_id
        AND h.parti_id IS NOT DISTINCT FROM ${t}.parti_id AND h.kaynak_statu_id IS NOT DISTINCT FROM ${t}.statu_id AND COALESCE(h.kaynak_kalite_durumu, 'serbest') = ${kalite} AND ${kosul}
        AND NOT EXISTS (SELECT FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)), 0)
    - COALESCE((SELECT sum(h.miktar) FROM stok_hareketi h
      WHERE h.tur = 'transfer' AND h.aciklama LIKE 'Fason gidiş düzeltmesi%' AND h.malzeme_id = ${t}.malzeme_id AND h.hedef_konum_id = ${t}.konum_id
        AND h.parti_id IS NOT DISTINCT FROM ${t}.parti_id AND h.hedef_statu_id IS NOT DISTINCT FROM ${t}.statu_id AND COALESCE(h.hedef_kalite_durumu, 'serbest') = ${kalite} AND ${kosul}), 0), 0)`;

// Örnek veri sayımı kaynaksız yazar. İlk parça kararının satırı da kaynaksızdır ama uygulamanındır: kararı veren kişi doludur.
export const ORNEK_SAYIM = (s: string): string => `(${s}.kaynak IS NULL AND ${s}.karar_veren_kisi_id IS NULL)`;

// Operasyon başına parça sayımı, ana emir toplamında. İki defter ayrıdır: sayım (`uretim_sayimi`) ve ayrılan hatalı parça (`uretim_emirleri_hatali_kaydi`).
// Fasona giden operasyonun sayımı yoktur; dönen ve firmada hurda olan parça fason hareketinden okunur.
// Hatalı parça ayrıldığı operasyondan sayılır; kararı kalite adımına ayrıca sayım yazar, o satır ikinci kez sayılmaz. Reworke giden parça operasyonda
// işlenmemiş sayılır: tekrar adımı (kolda aynı operasyon, emrin bütün parçası hatalıysa aynı emirde ayrı adım) onu yeniden sayar ya da yeniden
// hatalıya ayırır. Rework sırasında hurda olan parça operasyonun hurdasıdır.
// Kapsam: tek parçalı, dalsız emir; parçası firmadan firmaya geçen (aktarım) emrin stoğu hareket görmez. Eski sistemden girilen geçmiş sayım, devreye alınan ilk stok ve
// örnek verinin kaynaksız sayımı hareketsizdir; o ailenin stoğu sayımla tutmaz. Kaç emrin dışarıda kaldığını KAPSAM_DISI sayar.
export const OPERASYON = `
  kapsam AS (
    SELECT f.ana_id FROM aile f JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = f.emir_id
    GROUP BY 1
    HAVING count(*) FILTER (WHERE i.dugum IS NOT NULL OR i.stoga_yansiyan IS NOT NULL) = 0
      AND NOT EXISTS (SELECT FROM uretim_sayimi s JOIN aile y ON y.emir_id = s.emir_id WHERE y.ana_id = f.ana_id AND (s.kaynak = 'gecmis' OR ${ORNEK_SAYIM('s')}))
      AND NOT EXISTS (SELECT FROM uretim_emirleri_fason_aktarimi t JOIN uretim_emirleri_is_emri x ON x.id = t.is_emri_id JOIN aile y ON y.emir_id = x.uretim_emri_id
        WHERE y.ana_id = f.ana_id)
      AND NOT EXISTS (SELECT FROM uretim_emri e JOIN aile y ON y.emir_id = e.id WHERE y.ana_id = f.ana_id AND e.acilis_kaynagi = 'smartes')
  ),
  rota_isi AS (
    SELECT i.id, f.ana_id, i.op_no, i.sira, i.operasyon_id, i.uretim_emri_id = f.ana_id AS anada, i.fason_firma_id IS NOT NULL OR i.fason_firmasiz AS fason, i.kontrol_disi
    FROM uretim_emirleri_is_emri i JOIN aile f ON f.emir_id = i.uretim_emri_id JOIN kapsam USING (ana_id) WHERE i.tur = 'rota'
  ),
  op_adimi AS (
    SELECT id AS is_emri_id, ana_id, op_no, fason, false AS rework FROM rota_isi
    UNION
    SELECT x.id, a.ana_id, a.op_no, false, x.rework FROM op_adimi a JOIN uretim_emirleri_hatali_kaydi h ON h.is_emri_id = a.is_emri_id AND h.karar = 'rework'
      CROSS JOIN LATERAL (VALUES (h.tekrar_is_emri_id, false), (h.rework_is_emri_id, true)) x(id, rework) WHERE x.id IS NOT NULL
  ),
  hatali AS (
    SELECT h.id, a.ana_id, a.op_no, h.is_emri_id, h.adet, h.karar, h.rework_is_emri_id,
      COALESCE(h.tekrar_is_emri_id, (SELECT t.id FROM rota_isi r JOIN uretim_emirleri_is_emri t ON t.id = r.id
        WHERE h.hedef_emir_id <> h.uretim_emri_id AND t.uretim_emri_id = h.hedef_emir_id AND r.op_no = a.op_no)) AS tekrar_id
    FROM uretim_emirleri_hatali_kaydi h JOIN op_adimi a ON a.is_emri_id = h.is_emri_id WHERE h.iptal_zamani IS NULL
  ),
  parca AS (
    SELECT a.ana_id, a.op_no, s.tur, s.adet FROM uretim_sayimi s JOIN op_adimi a ON a.is_emri_id = s.is_emri_id WHERE NOT a.rework OR s.tur = 'hurda'
    UNION ALL
    SELECT a.ana_id, a.op_no, x.tur, x.adet FROM uretim_emirleri_fason_hareketi f JOIN op_adimi a ON a.is_emri_id = f.is_emri_id AND a.fason
      CROSS JOIN LATERAL (VALUES ('saglam', f.adet), ('hurda', COALESCE(f.hurda_adet, 0))) x(tur, adet) WHERE f.yon = 'donus'
    UNION ALL
    SELECT ana_id, op_no, CASE karar WHEN 'kabul' THEN 'saglam' WHEN 'sartli_kabul' THEN 'saglam' WHEN 'hurda' THEN 'hurda' WHEN 'red' THEN 'kalite_red' WHEN 'rework' THEN 'rework'
        ELSE 'kalite_bekliyor' END, adet
    FROM hatali
    UNION ALL
    SELECT h.ana_id, h.op_no, 'rework', -s.adet FROM hatali h JOIN uretim_sayimi s ON s.is_emri_id = h.tekrar_id OR (s.is_emri_id = h.rework_is_emri_id AND s.tur = 'hurda')
    WHERE h.karar = 'rework'
    UNION ALL
    SELECT h.ana_id, h.op_no, 'rework', -y.adet FROM hatali h JOIN hatali y ON y.is_emri_id IN (h.tekrar_id, h.rework_is_emri_id) WHERE h.karar = 'rework'
  ),
  op AS (
    SELECT r.ana_id, r.op_no, max(r.sira) FILTER (WHERE r.anada) AS sira, max(r.operasyon_id) FILTER (WHERE r.anada) AS operasyon_id, bool_or(r.fason) AS fason, bool_or(r.kontrol_disi) AS kontrol_disi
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

// Statüsüz malzemenin emre harcanması. Elle verilen (depodan emre çıkış, adımsız) sayımların son harcamasına göre ikiye ayrılır:
// önce verileni sonraki sayımlar düşer, sonra verileni düşecek sayım yoktur. AYAK ve AILE ister.
export const HARCAMA = `
  cekis AS (
    SELECT f.ana_id, y.malzeme_id, -y.miktar AS miktar, o.id AS hareket_id, y.is_emri_id IS NULL AND o.cikis_nedeni IS NOT DISTINCT FROM 'uretime_sarf' AS elle,
      EXISTS (SELECT FROM stok_hareketi g WHERE g.geri_alinan_id = o.id) AS geri_alinmis
    FROM ayak y JOIN aile f ON f.emir_id = y.uretim_emri_id JOIN stok_hareketi h ON h.id = y.hareket_id JOIN stok_hareketi o ON o.id = COALESCE(h.geri_alinan_id, h.id)
    WHERE y.statu_id IS NULL AND (o.tur = 'cikis' OR (o.tur = 'transfer' AND (o.kaynak_statu_id IS NULL) <> (o.hedef_statu_id IS NULL)))
      AND o.cikis_nedeni IS DISTINCT FROM 'sevk'
  ),
  son_sayim AS (SELECT ana_id, malzeme_id, max(hareket_id) AS hareket_id FROM cekis WHERE NOT elle AND NOT geri_alinmis GROUP BY 1, 2),
  harcama AS (
    SELECT c.ana_id, c.malzeme_id, sum(c.miktar) AS miktar,
      COALESCE(sum(c.miktar) FILTER (WHERE c.elle AND c.hareket_id < s.hareket_id), 0) AS elle_once,
      COALESCE(sum(c.miktar) FILTER (WHERE c.elle AND c.hareket_id > COALESCE(s.hareket_id, 0)), 0) AS elle_sonra
    FROM cekis c LEFT JOIN son_sayim s ON s.ana_id = c.ana_id AND s.malzeme_id = c.malzeme_id GROUP BY 1, 2
  )`;

export const KAPSAM_DISI = `WITH RECURSIVE ${AILE}, ${OPERASYON}
  SELECT count(DISTINCT f.ana_id)::int AS n FROM aile f JOIN uretim_sayimi s ON s.emir_id = f.emir_id WHERE f.ana_id NOT IN (SELECT ana_id FROM kapsam)`;
