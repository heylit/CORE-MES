-- 4297 (kullanıcı kararı 09.12): çok katmanlı emirde fasonun arkasına kendiliğinden konmuş GKK ve muayene adımı düğümsüz açılmıştı; düğüm
-- zinciri kopuyor, plan kök adımı alt düğümün son adımı bitmeden başlatıyordu. Bu adımlara arkasında durdukları fasonun düğüm alanları
-- yazılır. Satır silinmez; durum, sayım, süre, kişi ve anlar değişmez, yalnız dört düğüm alanı dolar.
-- Uçuştaki adım (fasonu gitmiş ya da dönmüş, kontrolü bitmemiş) dolmaz: stok adımı düğümsüzken mamulle, düğümlüyken düğüm malzemesiyle
-- çözer; yoldaki parçanın stok anahtarı değişmesin. Kapanışı açık bitmiş emir de uçuştadır (artan malzeme iadesi, sarf düzeltmesi aynı
-- anahtarı kullanır). Kalan sayısı NOTICE ile yazılır; sonraki güncelleme penceresinde tek satırlık yeni göç
-- aynı işlevi yeniden çağırır (uygulanmış göç yeniden koşmaz).
-- Geri alma yalnız izdeki satırlarla:
--   UPDATE uretim_emirleri_is_emri SET dugum = NULL, dugum_malzeme_id = NULL, kaynak_op_no = NULL, birim_carpani = NULL
--    WHERE id IN (SELECT is_emri_id FROM uretim_emirleri_kontrol_dugumu_izi);
CREATE TABLE uretim_emirleri_kontrol_dugumu_izi (
  is_emri_id int PRIMARY KEY REFERENCES uretim_emirleri_is_emri ON DELETE CASCADE,
  zaman timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER uretim_emirleri_kontrol_dugumu_izi_degismez BEFORE UPDATE ON uretim_emirleri_kontrol_dugumu_izi
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER uretim_emirleri_kontrol_dugumu_izi_bosaltilmaz BEFORE TRUNCATE ON uretim_emirleri_kontrol_dugumu_izi
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();

-- Metinler uygulamanın OTOMATIK_GKK ve OTOMATIK_MUAYENE sabitleridir (uretim-emirleri/kurallar.ts); uygulama da adımı bu metinle tanır.
CREATE FUNCTION uretim_emirleri_kontrol_dugumu_doldur() RETURNS TABLE (dolan int, kalan int) LANGUAGE sql AS $$
  WITH aday AS (
    SELECT g.id, f.dugum, f.dugum_malzeme_id, f.kaynak_op_no, f.birim_carpani,
           (g.durum = 'bekliyor' AND f.durum = 'bekliyor' AND NOT EXISTS (SELECT 1 FROM uretim_emirleri_fason_hareketi h WHERE h.is_emri_id = f.id))
             OR (e.durum IN ('bitti', 'iptal') AND NOT EXISTS (SELECT 1 FROM uretim_emirleri_kapanis k WHERE k.uretim_emri_id = e.id AND k.durum = 'acik')) AS uygun
      FROM uretim_emirleri_is_emri g
      JOIN uretim_emri e ON e.id = g.uretim_emri_id AND e.patlatma_id IS NOT NULL
      JOIN uretim_emirleri_is_emri_onculu o ON o.is_emri_id = g.id
      JOIN uretim_emirleri_is_emri f ON f.id = o.oncul_is_emri_id
     WHERE g.tur = 'ek' AND g.ek_aciklama IN ('Otomatik GKK', 'Otomatik kaynağında muayene') AND g.dugum IS NULL
       AND f.dugum IS NOT NULL AND (f.fason_firma_id IS NOT NULL OR f.fason_firmasiz)
       AND (SELECT count(*) FROM uretim_emirleri_is_emri_onculu x WHERE x.is_emri_id = g.id) = 1),
  dolan AS (
    UPDATE uretim_emirleri_is_emri i
       SET dugum = a.dugum, dugum_malzeme_id = a.dugum_malzeme_id, kaynak_op_no = a.kaynak_op_no, birim_carpani = a.birim_carpani
      FROM aday a WHERE a.uygun AND i.id = a.id
    RETURNING i.id),
  iz AS (INSERT INTO uretim_emirleri_kontrol_dugumu_izi (is_emri_id) SELECT id FROM dolan ON CONFLICT DO NOTHING RETURNING is_emri_id)
  SELECT (SELECT count(*) FROM dolan)::int, (SELECT count(*) FROM aday WHERE NOT uygun)::int;
$$;

DO $$
DECLARE r record;
BEGIN
  SELECT * INTO r FROM uretim_emirleri_kontrol_dugumu_doldur();
  RAISE NOTICE '4297: % kontrol adımına düğüm yazıldı; uçuşta kalan % adım sonraki pencerede doldurulur', r.dolan, r.kalan;
END $$;
