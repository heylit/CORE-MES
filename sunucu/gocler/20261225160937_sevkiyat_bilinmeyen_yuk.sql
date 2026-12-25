-- 4935: ağırlığı ya da paleti bilinmeyen iş 0 kg ve 1 palet diye yazılmaz, boş kalır. Palet sayısı durağa bir kez girilir; durağın bütün işleri aynı
-- girişin kimliğini, toplamını ve kalem sayısını taşır (paylasilan/sevk-yuku.ts). Kısıt gevşer, sütun eklenir; var olan satır değişmez.
ALTER TABLE sevkiyat_isi
  ALTER COLUMN agirlik_kilogram DROP NOT NULL,
  ALTER COLUMN palet_sayisi DROP NOT NULL,
  DROP CONSTRAINT sevkiyat_isi_yuk,
  ADD COLUMN palet_grubu uuid,
  ADD COLUMN palet_grubu_toplam int,
  ADD COLUMN palet_grubu_kalem int,
  ADD CONSTRAINT sevkiyat_isi_palet_grubu CHECK (
    (palet_grubu IS NULL AND palet_grubu_toplam IS NULL AND palet_grubu_kalem IS NULL)
    OR (palet_grubu IS NOT NULL AND palet_grubu_toplam IS NOT NULL AND palet_grubu_kalem IS NOT NULL
        AND palet_sayisi IS NULL AND palet_grubu_toplam BETWEEN 0 AND 100 AND palet_grubu_kalem >= 2));
