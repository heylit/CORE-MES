-- 5825: onayı geri alınan siparişten çözülen emir geldiği siparişi taşır; ortak projede öteki siparişin işlemi onu kendinin saymaz.
ALTER TABLE uretim_emri
  ADD COLUMN cozulen_siparis_id int CONSTRAINT uretim_emri_cozulen_siparis REFERENCES siparisler_siparis (id);
