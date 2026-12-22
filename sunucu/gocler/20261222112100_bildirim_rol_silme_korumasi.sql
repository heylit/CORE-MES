-- Rol ekrandan silinebilir (4692): alıcı seçilmiş rol silinirse bildirim sessizce alıcısız kalırdı; kullanılan rol silinmez.
ALTER TABLE bildirim_cagri_alicisi
  DROP CONSTRAINT bildirim_cagri_alicisi_rol_fk,
  ADD CONSTRAINT bildirim_cagri_alicisi_rol_fk FOREIGN KEY (rol_id) REFERENCES rol;

ALTER TABLE bildirim_tur_rolu
  DROP CONSTRAINT bildirim_tur_rolu_rol_fk,
  ADD CONSTRAINT bildirim_tur_rolu_rol_fk FOREIGN KEY (rol_id) REFERENCES rol;
