-- NC programı önce eklenir, sonra operasyonda seçilir (4077 a): program kimliği (tezgâhtaki numara ya da dosya adı) bütün programlarda
-- tekildir; program rotanın operasyonu yerine ön rotanın (eBOM) serbest operasyon dizisine de bağlanabilir, kartı olmayan eBOM parçası da
-- program alır. Yalnız ekler ve gevşetir: üç boş olabilen sütun, parça ve operasyon zorunluluğu kalkar; var olan satır değişmez.
ALTER TABLE proses_nc_programi
  ADD COLUMN program_kimligi text
    CONSTRAINT proses_nc_programi_kimlik_bicimi CHECK (program_kimligi IS NULL OR (btrim(program_kimligi) = program_kimligi AND program_kimligi <> '' AND char_length(program_kimligi) <= 60)),
  -- Ön rota operasyonları kayıtta yeniden yazıldığı için operasyona yabancı anahtar yoktur; bağlı OP'yi silen ön rota kaydını Proses reddeder.
  ADD COLUMN on_rota_id int CONSTRAINT proses_nc_programi_on_rota REFERENCES proses_on_rota,
  ADD COLUMN on_rota_op_no int CONSTRAINT proses_nc_programi_on_rota_op_no CHECK (on_rota_op_no BETWEEN 1 AND 9999),
  ALTER COLUMN malzeme_id DROP NOT NULL,
  ALTER COLUMN op_no DROP NOT NULL,
  ADD CONSTRAINT proses_nc_programi_on_rota_bagi CHECK ((on_rota_id IS NULL) = (on_rota_op_no IS NULL)),
  -- Rota operasyonu parçanın kartıyla anlam taşır; kartsız program yalnız ön rota üzerinden bir parçaya aittir.
  ADD CONSTRAINT proses_nc_programi_op_parcali CHECK (op_no IS NULL OR malzeme_id IS NOT NULL),
  ADD CONSTRAINT proses_nc_programi_parcasi CHECK (malzeme_id IS NOT NULL OR on_rota_id IS NOT NULL);

-- Kimlik büyük ve küçük harften, Türkçe I/İ/ı yazımından bağımsız tekildir (4045 kalıbı); eski program kimliğini bırakır.
CREATE UNIQUE INDEX proses_nc_programi_kimlik_tekil
  ON proses_nc_programi (lower(translate(program_kimligi, 'IİıŞĞÜÖÇ', 'iiişğüöç'))) WHERE durum <> 'eski' AND program_kimligi IS NOT NULL;
CREATE INDEX proses_nc_programi_on_rota_idx ON proses_nc_programi (on_rota_id, on_rota_op_no);
