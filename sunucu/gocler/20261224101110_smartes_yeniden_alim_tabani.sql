-- 4850: bağı koparılıp baştan alınan satırın açılış adedi kopma anında alınır; o ana kadarki sayımlar yeni emirde ikinci kez sayılmaz.
ALTER TABLE smartes_is_emri
  -- Boş: taban senkron açılışındaki adettir.
  ADD COLUMN taban_ani timestamptz;
