-- 3832: yayınlanan değişikliğin bölüm bildirimi (ECN) ve teyidi. Yalnız ekleme: yeni tablo; geçmiş olay CHECK'i iki olayla genişler,
-- var olan satırlar değişmez. ECN numarası ECO numarasından türer; ayrı ECN tablosu yoktur, ECN = yayınlanmış emrin teyit satırları.
CREATE TABLE degisiklik_yonetimi_ecn_teyidi (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  emir_id int NOT NULL REFERENCES degisiklik_yonetimi_emir,
  bolum text NOT NULL CONSTRAINT degisiklik_yonetimi_ecn_teyidi_bolum_degeri CHECK (
    bolum IN ('uretim', 'kalite', 'takimhane', 'satin_alma', 'depo')
  ),
  okuyan_kisi_id int REFERENCES kisi,
  okundu timestamptz,
  uygulayan_kisi_id int REFERENCES kisi,
  uygulandi timestamptz,
  aciklama text CONSTRAINT degisiklik_yonetimi_ecn_teyidi_aciklama_bicimi CHECK (
    aciklama IS NULL OR (btrim(aciklama) <> '' AND char_length(aciklama) <= 1000)
  ),
  CONSTRAINT degisiklik_yonetimi_ecn_teyidi_tek UNIQUE (emir_id, bolum),
  CONSTRAINT degisiklik_yonetimi_ecn_teyidi_okuma_butun CHECK ((okuyan_kisi_id IS NULL) = (okundu IS NULL)),
  CONSTRAINT degisiklik_yonetimi_ecn_teyidi_uygulama_butun CHECK ((uygulayan_kisi_id IS NULL) = (uygulandi IS NULL)),
  -- Uygulandı demek için önce okundu denir; teyit geri alınmaz (servis yalnız NULL alanı doldurur).
  CONSTRAINT degisiklik_yonetimi_ecn_teyidi_once_okuma CHECK (uygulandi IS NULL OR (okundu IS NOT NULL AND uygulandi >= okundu))
);
CREATE INDEX degisiklik_yonetimi_ecn_teyidi_bekleyen_idx ON degisiklik_yonetimi_ecn_teyidi (emir_id) WHERE uygulandi IS NULL;

ALTER TABLE degisiklik_yonetimi_gecmis DROP CONSTRAINT degisiklik_yonetimi_gecmis_olay_degeri;
ALTER TABLE degisiklik_yonetimi_gecmis ADD CONSTRAINT degisiklik_yonetimi_gecmis_olay_degeri CHECK (olay IN (
  'talep_gonderildi', 'siniflandirildi', 'etki_analizi', 'ccb_onay', 'ccb_ret', 'musteri_onayi', 'emir_acildi', 'taslak_acildi',
  'kalem_kaydedildi', 'yayina_gonderildi', 'geri_gonderildi', 'yayinlandi', 'karar', 'mrb_karar', 'toplu_karar', 'karar_ertelendi',
  'kararlar_tamam', 'fai_onaylandi', 'fai_tamam', 'kapandi', 'geri_cekildi', 'ecn_okundu', 'ecn_uygulandi'
));
