-- 4952: değişiklik kurulunda dört birimin ayrı imzası. Yalnız ekleme: yeni tablo; geçmiş olay CHECK'i bir olayla genişler, var olan
-- satırlar değişmez. Tek imzayla verilmiş eski kararlar geçmişte kalır, imza satırı uydurulmaz.
CREATE TABLE degisiklik_yonetimi_kurul_imzasi (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  talep_id int NOT NULL REFERENCES degisiklik_yonetimi_talep,
  birim text NOT NULL CONSTRAINT degisiklik_yonetimi_kurul_imzasi_birim_degeri CHECK (birim IN ('kalite', 'planlama', 'uretim', 'tasarim')),
  karar text NOT NULL CONSTRAINT degisiklik_yonetimi_kurul_imzasi_karar_degeri CHECK (karar IN ('onay', 'ret')),
  kisi_id int NOT NULL REFERENCES kisi,
  zaman timestamptz NOT NULL DEFAULT now(),
  aciklama text CONSTRAINT degisiklik_yonetimi_kurul_imzasi_aciklama_bicimi CHECK (
    aciklama IS NULL OR (btrim(aciklama) <> '' AND char_length(aciklama) <= 1000)
  ),
  -- Yetkilisi olmayan birim adına sistem yöneticisinin imzası.
  yerine boolean NOT NULL DEFAULT false,
  CONSTRAINT degisiklik_yonetimi_kurul_imzasi_birim_tek UNIQUE (talep_id, birim),
  CONSTRAINT degisiklik_yonetimi_kurul_imzasi_gerekce CHECK (aciklama IS NOT NULL OR (karar = 'onay' AND NOT yerine))
);
-- Bir kişi bir talepte yalnız bir birimin kendi imzasını verir.
CREATE UNIQUE INDEX degisiklik_yonetimi_kurul_imzasi_kisi_tek ON degisiklik_yonetimi_kurul_imzasi (talep_id, kisi_id) WHERE NOT yerine;
CREATE TRIGGER degisiklik_yonetimi_kurul_imzasi_degismez BEFORE UPDATE OR DELETE ON degisiklik_yonetimi_kurul_imzasi
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER degisiklik_yonetimi_kurul_imzasi_bosaltilmaz BEFORE TRUNCATE ON degisiklik_yonetimi_kurul_imzasi
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();

ALTER TABLE degisiklik_yonetimi_gecmis DROP CONSTRAINT degisiklik_yonetimi_gecmis_olay_degeri;
ALTER TABLE degisiklik_yonetimi_gecmis ADD CONSTRAINT degisiklik_yonetimi_gecmis_olay_degeri CHECK (olay IN (
  'talep_gonderildi', 'siniflandirildi', 'etki_analizi', 'ccb_onay', 'ccb_ret', 'musteri_onayi', 'emir_acildi', 'taslak_acildi',
  'kalem_kaydedildi', 'yayina_gonderildi', 'geri_gonderildi', 'yayinlandi', 'karar', 'mrb_karar', 'toplu_karar', 'karar_ertelendi',
  'kararlar_tamam', 'fai_onaylandi', 'fai_tamam', 'kapandi', 'geri_cekildi', 'ecn_okundu', 'ecn_uygulandi', 'ccb_birim_onayi'
));
