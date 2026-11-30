-- 3998 b: konfigürasyon ECO'su olmayan parçada bir kez elle kilitlenir (ilk kilit; emirsiz, sıra 1); sonraki her konfigürasyon ECO
-- yayınıyla gelir. NC programı aynı satırda sürümlendiği için öğe kilitlendiği andaki sürümü taşır. PFMEA öğe türü olarak yer alır
-- (sahibi Proses bağlayınca). Yalnız ekler: var olan satırlar 'ecn' kaynaklı kalır, sürümleri boş (bilinmiyor); hiçbir satır değişmez.
ALTER TABLE degisiklik_yonetimi_konfigurasyon
  ALTER COLUMN emir_id DROP NOT NULL,
  ADD COLUMN kaynak text NOT NULL DEFAULT 'ecn'
    CONSTRAINT degisiklik_yonetimi_konfigurasyon_kaynak_degeri CHECK (kaynak IN ('ecn', 'ilk_kilit')),
  ADD CONSTRAINT degisiklik_yonetimi_konfigurasyon_kaynak_emri CHECK ((kaynak = 'ecn') = (emir_id IS NOT NULL)),
  ADD CONSTRAINT degisiklik_yonetimi_konfigurasyon_ilk_kilit_sirasi CHECK (kaynak <> 'ilk_kilit' OR sira = 1);

ALTER TABLE degisiklik_yonetimi_konfigurasyon_ogesi
  ADD COLUMN surum int CONSTRAINT degisiklik_yonetimi_konfigurasyon_ogesi_surum_pozitif CHECK (surum IS NULL OR surum > 0),
  DROP CONSTRAINT degisiklik_yonetimi_konfigurasyon_ogesi_tur_degeri,
  ADD CONSTRAINT degisiklik_yonetimi_konfigurasyon_ogesi_tur_degeri CHECK (
    tur IN ('cizim', 'model-3b', 'rota', 'islem-sartnamesi', 'kontrol-plani', 'nc-programi', 'markalama-tanimi', 'pfmea')
  );

-- ECO öğesi NC programının sürüm geçişini taşır (program kimliği aynı, sürüm değişir): eski sürüm konfigürasyondan, yeni sürüm kaydedilen
-- onaylı sürümdür. Sürüm yalnız NC öğesinde dolar. Var olan satırlar boş kalır; "değişir" kısıtı yalnız NC sürüm geçişi için genişler.
ALTER TABLE degisiklik_yonetimi_emir_ogesi
  ADD COLUMN eski_surum int CONSTRAINT degisiklik_yonetimi_emir_ogesi_eski_surum_pozitif CHECK (eski_surum > 0),
  ADD COLUMN yeni_surum int CONSTRAINT degisiklik_yonetimi_emir_ogesi_yeni_surum_pozitif CHECK (yeni_surum > 0),
  ADD CONSTRAINT degisiklik_yonetimi_emir_ogesi_surum_nc CHECK (tur = 'nc-programi' OR (eski_surum IS NULL AND yeni_surum IS NULL)),
  DROP CONSTRAINT degisiklik_yonetimi_emir_ogesi_degisir,
  ADD CONSTRAINT degisiklik_yonetimi_emir_ogesi_degisir CHECK (
    eski_revizyon_id IS DISTINCT FROM yeni_revizyon_id OR (tur = 'nc-programi' AND yeni_surum IS NOT NULL AND eski_surum IS DISTINCT FROM yeni_surum)
  );
