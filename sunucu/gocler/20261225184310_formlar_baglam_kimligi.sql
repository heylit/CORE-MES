-- 4886 D3: kimliği sayı olmayan kayda (uygunsuzluk) bağlı form. Yalnız ekler: eski bağların sayı kimliği olduğu gibi kalır.
ALTER TABLE formlar_kayit
  ADD COLUMN baglam_kimlik text CONSTRAINT formlar_kayit_baglam_kimlik CHECK (char_length(btrim(baglam_kimlik)) BETWEEN 1 AND 200),
  DROP CONSTRAINT formlar_kayit_baglam_butun,
  ADD CONSTRAINT formlar_kayit_baglam_butun CHECK (
    (baglam_tur IS NULL) = (baglam_ad IS NULL) AND num_nonnulls(baglam_id, baglam_kimlik) = CASE WHEN baglam_tur IS NULL THEN 0 ELSE 1 END
  );
CREATE INDEX formlar_kayit_baglam_kimlikle ON formlar_kayit (baglam_tur, baglam_kimlik, id DESC) WHERE baglam_kimlik IS NOT NULL;
