-- Kayda bağlı form: başka modülün kaydından açılan form o kaydı anar (tür genel aramanın kayıt türüdür, ad o anki kopyadır).
-- Formlar varlığı okuyamaz (katman); bağ etikettir, yabancı anahtar değildir. Üçü birlikte boş ya da birlikte dolu.
ALTER TABLE formlar_kayit
  ADD COLUMN baglam_tur text,
  ADD COLUMN baglam_id int,
  ADD COLUMN baglam_ad text,
  ADD CONSTRAINT formlar_kayit_baglam_butun CHECK (
    (baglam_tur IS NULL) = (baglam_id IS NULL) AND (baglam_tur IS NULL) = (baglam_ad IS NULL)
  ),
  ADD CONSTRAINT formlar_kayit_baglam_ad_dolu CHECK (baglam_ad IS NULL OR btrim(baglam_ad) <> '');
CREATE INDEX formlar_kayit_baglam ON formlar_kayit (baglam_tur, baglam_id, id DESC) WHERE baglam_tur IS NOT NULL;
