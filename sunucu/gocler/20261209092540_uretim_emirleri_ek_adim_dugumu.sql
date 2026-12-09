-- 4303 (kullanıcı kararı 09.12): çok katmanlı emre sonradan giren rework, tamir ve ek adım (hatalı parçanın kalite, rework ve tekrar adımı)
-- düğümsüz açılıyordu; düğüm zinciri kopuyor, plan kök adımı alt düğüm bitmeden başlatıyor, stok adımı mamulle çözüyordu. 4297'nin doldurma
-- işlevi genişler: bu adımlara öncülünün düğüm alanları yazılır. Satır silinmez; yalnız dört düğüm alanı dolar.
-- Öncül çalışma anındaki gibidir: adımın öncül satırı varsa tek öncülü (birden çoksa dolmaz); öncülsüz (bağımsız ya da dalsız) adımda emirde
-- sırası bir küçük adım. Zincir (kalite, rework, tekrar) tek çağrıda dolar: işlev değişiklik kalmayana dek tekrarlar.
-- Uçuş: adım başlamışsa dolmaz. Öncülüne bağlı adım dolunca öncül düğüm sonu olmaktan çıkar; öncül başlamış ya da (fason) gitmişse dolmaz
-- (4297 k1). Öncülüne bağlı olmayan adım öncülün düğüm sonunu değiştirmez, öncülün durumuna bakılmaz (hatalı adım kapanmıştır).
-- Emri kapanmış (kapanışı açık değil) her satır dolar (4297 k4). Kalan sayısı NOTICE ile yazılır; sonraki pencerede işlev yeniden çağrılır.
-- İzin kaynağı satırın türüne göredir: otomatik GKK ve muayene '4297', öteki '4303'. Geri alma kaynağa göre:
--   UPDATE uretim_emirleri_is_emri SET dugum = NULL, dugum_malzeme_id = NULL, kaynak_op_no = NULL, birim_carpani = NULL
--    WHERE id IN (SELECT is_emri_id FROM uretim_emirleri_kontrol_dugumu_izi WHERE kaynak = '4303');
ALTER TABLE uretim_emirleri_kontrol_dugumu_izi ADD COLUMN kaynak text NOT NULL DEFAULT '4297'
  CONSTRAINT uretim_emirleri_kontrol_dugumu_izi_kaynak CHECK (kaynak IN ('4297', '4303'));

-- Metinler uygulamanın OTOMATIK_GKK ve OTOMATIK_MUAYENE sabitleridir (uretim-emirleri/kurallar.ts).
CREATE FUNCTION uretim_emirleri_dugum_adaylari()
  RETURNS TABLE (id int, dugum text, dugum_malzeme_id int, kaynak_op_no int, birim_carpani numeric, uygun boolean, kaynak text) LANGUAGE sql STABLE AS $$
  SELECT g.id, f.dugum, f.dugum_malzeme_id, f.kaynak_op_no, f.birim_carpani,
         (g.durum = 'bekliyor' AND (NOT b.bagli OR (f.durum = 'bekliyor' AND NOT EXISTS (SELECT 1 FROM uretim_emirleri_fason_hareketi h WHERE h.is_emri_id = f.id))))
           OR (e.durum IN ('bitti', 'iptal') AND NOT EXISTS (SELECT 1 FROM uretim_emirleri_kapanis k WHERE k.uretim_emri_id = e.id AND k.durum = 'acik')),
         CASE WHEN g.tur = 'ek' AND g.ek_aciklama IN ('Otomatik GKK', 'Otomatik kaynağında muayene') THEN '4297' ELSE '4303' END
    FROM uretim_emirleri_is_emri g
    JOIN uretim_emri e ON e.id = g.uretim_emri_id AND e.patlatma_id IS NOT NULL
    CROSS JOIN LATERAL (SELECT EXISTS (SELECT 1 FROM uretim_emirleri_is_emri_onculu o WHERE o.is_emri_id = g.id) AS bagli,
                               (SELECT count(*) FROM uretim_emirleri_is_emri_onculu o WHERE o.is_emri_id = g.id) AS sayi) b
    JOIN uretim_emirleri_is_emri f ON f.id = CASE
           WHEN b.bagli THEN (SELECT o.oncul_is_emri_id FROM uretim_emirleri_is_emri_onculu o WHERE o.is_emri_id = g.id AND b.sayi = 1)
           ELSE (SELECT p.id FROM uretim_emirleri_is_emri p WHERE p.uretim_emri_id = g.uretim_emri_id AND p.sira < g.sira ORDER BY p.sira DESC LIMIT 1) END
   WHERE g.dugum IS NULL AND g.tur IN ('ek', 'rework', 'tamir') AND f.dugum IS NOT NULL
     AND (g.tur <> 'ek' OR g.ek_aciklama NOT IN ('Otomatik GKK', 'Otomatik kaynağında muayene') OR f.fason_firma_id IS NOT NULL OR f.fason_firmasiz);
$$;

CREATE OR REPLACE FUNCTION uretim_emirleri_kontrol_dugumu_doldur() RETURNS TABLE (dolan int, kalan int) LANGUAGE plpgsql AS $$
DECLARE
  n int;
  toplam int := 0;
BEGIN
  LOOP
    WITH guncel AS (
      UPDATE uretim_emirleri_is_emri i
         SET dugum = a.dugum, dugum_malzeme_id = a.dugum_malzeme_id, kaynak_op_no = a.kaynak_op_no, birim_carpani = a.birim_carpani
        FROM uretim_emirleri_dugum_adaylari() a WHERE a.uygun AND i.id = a.id
      RETURNING i.id, a.kaynak),
    yazilan AS (INSERT INTO uretim_emirleri_kontrol_dugumu_izi (is_emri_id, kaynak) SELECT u.id, u.kaynak FROM guncel u ON CONFLICT DO NOTHING RETURNING 1)
    SELECT count(*) INTO n FROM guncel;
    toplam := toplam + n;
    EXIT WHEN n = 0;
  END LOOP;
  dolan := toplam;
  SELECT count(*) INTO kalan FROM uretim_emirleri_dugum_adaylari() a WHERE NOT a.uygun;
  RETURN NEXT;
END $$;

DO $$
DECLARE r record;
BEGIN
  SELECT * INTO r FROM uretim_emirleri_kontrol_dugumu_doldur();
  RAISE NOTICE '4303: % adıma düğüm yazıldı; uçuşta kalan % adım sonraki pencerede doldurulur', r.dolan, r.kalan;
END $$;
