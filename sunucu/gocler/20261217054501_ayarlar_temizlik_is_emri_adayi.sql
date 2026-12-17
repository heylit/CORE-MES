-- 4549: iş emri adayı SmartES kilidi de yalnız değişmezlik korumasıdır: deneme temizliğinde öteki SmartES kilitleriyle birlikte kapanır.
CREATE OR REPLACE FUNCTION ayarlar_temizlik_kapanir_tetik(p_islev text) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path FROM CURRENT AS $$
  SELECT p_islev = ANY (ARRAY[
    'yalniz_ekleme', 'ik_kayit_koru', 'ik_bes_hareket_koru', 'malzeme_katalog_karti_koru', 'emir_adimi_degismez', 'kalite_merkezi_iz_degismez',
    'plan_senaryo_satiri_korunur', 'plan_planlama_kaydi_gecmisi_silinmez', 'plan_senaryo_degisikligi_silinmez', 'plan_senaryosu_korunur',
    'rota_icerik_kilitli', 'rota_sartname_surumu_kilitli', 'rota_tanimi_kilitli', 'rota_revizyon_kilitli', 'rota_adim_sartnamesi_kilitli',
    'recete_rota_kayit_gecmisi_silinmez', 'cnc_kurulum_kayit_gecmisi_silinmez', 'belge_merkezi_revizyon_degismez',
    'uretim_emirleri_hatali_kaydi_karar_bir_kez', 'atolye_silinmez', 'atolye_model_parca_yazimi', 'atolye_kroki_parca_yazimi',
    'arkon_anomali_kesin_korumasi', 'uretim_emri_smartes_kilidi', 'uretim_emirleri_is_emri_smartes_kilidi',
    'uretim_emirleri_is_emri_adayi_smartes_kilidi'
  ])
$$;
