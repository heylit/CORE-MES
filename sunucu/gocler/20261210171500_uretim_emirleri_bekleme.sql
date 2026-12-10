-- Is emri adimi rotadaki adim sonrasi beklemeyi (dk) kopyalar; plan ardil adimi bu kadar ertelerken tezgahi bosaltir (4366).
ALTER TABLE uretim_emirleri_is_emri ADD COLUMN bekleme_dk numeric(10, 4)
  CONSTRAINT uretim_emirleri_is_emri_bekleme CHECK (bekleme_dk > 0 AND bekleme_dk <= 99999);
