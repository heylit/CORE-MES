-- 4293 (kart "a"): emir başına son durum notu. Yeni ve boş tablo; adım statülerine dokunmaz. Satır güncellenmez, tablo boşaltılmaz;
-- güncel not emrin en son satırıdır, temizle metinsiz yeni satırdır. Emir silinince (bekleyen emir, deneme verisi temizleme) notları da gider.
-- Eşanlı yazım: her satır yazıldığı andaki son satırı (onceki_id) taşır; aynı önceki üstüne ikinci yazım tekillikten döner (Risk s1).
CREATE TABLE uretim_emri_son_durum (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  emir_id int NOT NULL REFERENCES uretim_emri ON DELETE CASCADE,
  onceki_id int REFERENCES uretim_emri_son_durum ON DELETE CASCADE,
  metin text,
  etiket text CONSTRAINT uretim_emri_son_durum_etiket CHECK (etiket IS NULL OR etiket IN (
    'program', 'cizim', 'makine', 'talep', 'siparis', 'malzeme', 'firma', 'fasonda', 'onceki', 'diger')),
  kisi_id int NOT NULL REFERENCES kisi,
  zaman timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uretim_emri_son_durum_metin CHECK (
    (metin IS NULL AND etiket IS NULL) OR (metin IS NOT NULL AND btrim(metin) <> '' AND char_length(metin) <= 300)),
  CONSTRAINT uretim_emri_son_durum_sira UNIQUE NULLS NOT DISTINCT (emir_id, onceki_id)
);
CREATE INDEX uretim_emri_son_durum_emir ON uretim_emri_son_durum (emir_id, id DESC);
CREATE INDEX uretim_emri_son_durum_kisi_fk_idx ON uretim_emri_son_durum (kisi_id);
CREATE INDEX uretim_emri_son_durum_onceki_fk_idx ON uretim_emri_son_durum (onceki_id);

CREATE TRIGGER uretim_emri_son_durum_degismez BEFORE UPDATE ON uretim_emri_son_durum
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER uretim_emri_son_durum_bosaltilmaz BEFORE TRUNCATE ON uretim_emri_son_durum
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
