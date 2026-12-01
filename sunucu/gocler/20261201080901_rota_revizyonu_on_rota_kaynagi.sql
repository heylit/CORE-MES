-- Ön rotadan açılan taslak (3958-6 b) kaynağını taşır: rotaya yalnız kaynak ön rota ve sürümü yazılır. Ön rota Proses'in tablosudur,
-- rota Proses'i bilmez: yabancı anahtar yoktur. Yalnız ekler; var olan satırlar boş kalır.
ALTER TABLE rota_revizyonu
  ADD COLUMN kaynak_on_rota_id int CONSTRAINT rota_revizyonu_kaynak_on_rota_pozitif CHECK (kaynak_on_rota_id > 0),
  ADD COLUMN kaynak_on_rota_surumu int CONSTRAINT rota_revizyonu_kaynak_on_rota_surumu_pozitif CHECK (kaynak_on_rota_surumu > 0),
  ADD CONSTRAINT rota_revizyonu_kaynak_on_rota_butun CHECK ((kaynak_on_rota_id IS NULL) = (kaynak_on_rota_surumu IS NULL));
