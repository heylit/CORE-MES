-- 4248 R: rota adımının varsayılan giriş ve çıkış yeri (stok konumu); boş = istasyonun yeri (bugünkü kural). Yalnız ekler.
ALTER TABLE rota_adimi
  ADD COLUMN giris_konum_id int CONSTRAINT rota_adimi_giris_konum_bagi REFERENCES stok_konum (id) ON DELETE RESTRICT,
  ADD COLUMN cikis_konum_id int CONSTRAINT rota_adimi_cikis_konum_bagi REFERENCES stok_konum (id) ON DELETE RESTRICT;

-- Emir açılırken adımın yeri iş emrine kopyalanır (ekipman kalıbı): rota sonradan değişse de süren emrin yeri değişmez. İki yer de boşsa satır yok.
CREATE TABLE rota_is_emri_yeri (
  is_emri_id int PRIMARY KEY CONSTRAINT rota_is_emri_yeri_is_emri_bagi REFERENCES uretim_emirleri_is_emri (id) ON DELETE CASCADE,
  giris_konum_id int CONSTRAINT rota_is_emri_yeri_giris_bagi REFERENCES stok_konum (id) ON DELETE RESTRICT,
  cikis_konum_id int CONSTRAINT rota_is_emri_yeri_cikis_bagi REFERENCES stok_konum (id) ON DELETE RESTRICT,
  CONSTRAINT rota_is_emri_yeri_dolu CHECK (num_nonnulls(giris_konum_id, cikis_konum_id) > 0)
);
CREATE INDEX rota_adimi_giris_konum_fk_idx ON rota_adimi (giris_konum_id);
CREATE INDEX rota_adimi_cikis_konum_fk_idx ON rota_adimi (cikis_konum_id);
CREATE INDEX rota_is_emri_yeri_giris_fk_idx ON rota_is_emri_yeri (giris_konum_id);
CREATE INDEX rota_is_emri_yeri_cikis_fk_idx ON rota_is_emri_yeri (cikis_konum_id);
-- Kopya değişmez (iş emri silinince CASCADE ile gider).
CREATE TRIGGER rota_is_emri_yeri_degismez BEFORE UPDATE ON rota_is_emri_yeri
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
