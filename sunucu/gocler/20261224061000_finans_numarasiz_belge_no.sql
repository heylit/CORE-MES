-- Ödenmiş düzenli ödemenin (kira, elektrik) faturası sonra gelir: kapanmış belgenin boş numarası yazılabilir. Yazılmış numara ve kategori yine değişmez.
CREATE OR REPLACE FUNCTION finans_belge_kategori_kilidi() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.kategori IS DISTINCT FROM OLD.kategori OR (OLD.belge_no IS NOT NULL AND NEW.belge_no IS DISTINCT FROM OLD.belge_no))
     AND finans_belge_kapanan(OLD.id) > 0 THEN
    RAISE EXCEPTION 'Kapanmış ya da kısmen kapanmış belgenin kategorisi ve belge no''su değişmez.' USING ERRCODE = 'check_violation', CONSTRAINT = 'finans_belge_kapali_kategori';
  END IF;
  RETURN NEW;
END $$;
