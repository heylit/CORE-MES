-- 4090-5 Hazırla: emrin takım seti raftan toplanıp "hazırlandı" diye işaretlenir, sonra tezgâha tek tuşla gönderilir. Yalnız ekler; veri silmez, dönüştürmez.
-- Emir başına tek satır. Gönderim stokta Takımhane çıkışıdır (stok_teslim); burada yalnız kim, ne zaman hazırladı ve gönderdi durur.
CREATE TABLE takimhane_emir_hazirligi (
  uretim_emri_id int PRIMARY KEY CONSTRAINT takimhane_emir_hazirligi_emir REFERENCES uretim_emri (id) ON DELETE CASCADE,
  hazirlayan_kisi_id int NOT NULL CONSTRAINT takimhane_emir_hazirligi_hazirlayan REFERENCES kisi (id),
  hazirlandi timestamptz NOT NULL DEFAULT now(),
  teslim_eden_kisi_id int CONSTRAINT takimhane_emir_hazirligi_teslim_eden REFERENCES kisi (id),
  teslim_edildi timestamptz,
  surum int NOT NULL DEFAULT 1,
  CONSTRAINT takimhane_emir_hazirligi_teslim_butun CHECK ((teslim_eden_kisi_id IS NULL) = (teslim_edildi IS NULL)),
  CONSTRAINT takimhane_emir_hazirligi_sira CHECK (teslim_edildi IS NULL OR teslim_edildi >= hazirlandi)
);
