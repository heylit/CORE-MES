-- 4604 D3 (kart S2 a): rafa ya da stok alanına ait olmayan zemin karesi ilk kullanımda stok konumu olur. Kimlik bölüm, sütun ve
-- satırdır (sıfırdan); kare merkezi metre olarak saklanır ki hücre boyu ya da bölüm ölçüsü değişince kayan stoklu kare yakalansın.
-- Yalnız sütun ve kısıt eklenir; var olan satırlar değişmez, elle açılmış depo zemini konumları olduğu gibi kalır.
DO $$
DECLARE zemin bigint;
BEGIN
  SELECT count(*) INTO zemin FROM stok_konum WHERE tur = 'depo_zemini';
  RAISE NOTICE 'stok_kare_konumu: % depo zemini konumu degismez.', zemin;
END $$;

ALTER TABLE stok_konum
  ADD COLUMN zemin_salon_id int,
  ADD COLUMN zemin_sutun int,
  ADD COLUMN zemin_satir int,
  ADD COLUMN zemin_x numeric(6, 2),
  ADD COLUMN zemin_z numeric(6, 2),
  -- Bölüm silinirse konum kalır (stoklu olabilir); kare bağı düşer, konum "haritada yok" listesine geçer.
  ADD CONSTRAINT stok_konum_zemin_salon_bagi FOREIGN KEY (zemin_salon_id) REFERENCES atolye_salon(id) ON DELETE SET NULL,
  ADD CONSTRAINT stok_konum_zemin_butun CHECK (
    (zemin_sutun IS NULL) = (zemin_satir IS NULL) AND (zemin_sutun IS NULL) = (zemin_x IS NULL) AND (zemin_sutun IS NULL) = (zemin_z IS NULL)
    AND (zemin_sutun IS NOT NULL OR zemin_salon_id IS NULL)),
  ADD CONSTRAINT stok_konum_zemin_turu CHECK (zemin_sutun IS NULL OR tur = 'depo_zemini'),
  ADD CONSTRAINT stok_konum_zemin_sayilari CHECK (zemin_sutun >= 0 AND zemin_satir >= 0),
  ADD CONSTRAINT stok_konum_zemin_kare_tek UNIQUE (zemin_salon_id, zemin_sutun, zemin_satir);
