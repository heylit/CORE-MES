-- 3998: PFMEA, ECO öğesi olur (Proses yayını ECO kapısına sorar, 3998-3). Öğe kimliği Proses'in PFMEA yayın numarasıdır.
-- Yalnız tür listesi genişler; hiçbir satır değişmez.
ALTER TABLE degisiklik_yonetimi_emir_ogesi
  DROP CONSTRAINT degisiklik_yonetimi_emir_ogesi_tur_degeri,
  ADD CONSTRAINT degisiklik_yonetimi_emir_ogesi_tur_degeri CHECK (
    tur IN ('cizim', 'model-3b', 'rota', 'islem-sartnamesi', 'kontrol-plani', 'nc-programi', 'markalama-tanimi', 'pfmea')
  );

-- Kayıtsız yürürlük olayı Proses'ten de gelir (NC onayı, PFMEA yayını; roller dağıtılmadan önce kapı geçirir ve günlüğe yazar).
ALTER TABLE degisiklik_yonetimi_olay
  DROP CONSTRAINT degisiklik_yonetimi_olay_ilgili_degeri,
  ADD CONSTRAINT degisiklik_yonetimi_olay_ilgili_degeri CHECK (
    ilgili IN ('uretim-emirleri', 'rota', 'belge-merkezi', 'malzemeler', 'stok', 'plan', 'kalite-merkezi', 'sevkiyat', 'proses')
  );
