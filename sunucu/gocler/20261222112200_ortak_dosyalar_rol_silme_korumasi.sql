-- Rol ekrandan silinebilir (4692): klasör yetkisi verilmiş rol silinirse yetki satırı sessizce giderdi; kullanılan rol silinmez.
ALTER TABLE ortak_dosyalar_yetki
  DROP CONSTRAINT ortak_dosyalar_yetki_rol_fk,
  ADD CONSTRAINT ortak_dosyalar_yetki_rol_fk FOREIGN KEY (rol_id) REFERENCES rol;
