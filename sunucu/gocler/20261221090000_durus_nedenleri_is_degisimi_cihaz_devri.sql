-- 4649 a: terminalde nedensiz duraklatma kalktı; iş değişiminde ve makine başka cihaza devredilince çalışan iş nedenli durur. İki neden
-- sabit kodla durur (terminal ve uretim-emirleri kodu tanır). Yalnız satır eklenir; aynı kod önceden açılmışsa dokunulmaz (adı yöneticinin).
-- İş değişimi plansızdır (soru 33/50: makine boşta kalırsa plansız duruş); devirde makine yeni işte çalışır, planlı sayılır (Risk 5).
INSERT INTO durus_nedeni (kod, ad, kategori, sira)
SELECT v.kod, v.ad, v.kategori, COALESCE((SELECT max(sira) FROM durus_nedeni), 0) + v.n
  FROM (VALUES ('IS-DEGISIMI', 'İş değişimi', 'plansiz', 1), ('CIHAZ-DEVRI', 'Başka cihaza devredildi', 'planli', 2)) AS v (kod, ad, kategori, n)
ON CONFLICT (kod) DO NOTHING;

DO $$
DECLARE
  n int := (SELECT count(*) FROM durus_nedeni WHERE kod IN ('IS-DEGISIMI', 'CIHAZ-DEVRI'));
BEGIN
  IF n <> 2 THEN RAISE EXCEPTION 'durus_nedenleri_is_degisimi_cihaz_devri: iki sabit neden bekleniyordu, % var', n; END IF;
END $$;
