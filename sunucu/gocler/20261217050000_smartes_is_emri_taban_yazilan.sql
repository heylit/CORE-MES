-- 4531 D3c2: alınmış satırın açılış öncesi ilerlemesi (taban) emre bir kez yazılır; yazılan adet iz olarak kalır (NULL: henüz yazılmadı).
ALTER TABLE smartes_is_emri ADD COLUMN taban_yazilan numeric CONSTRAINT smartes_is_emri_taban_yazilan CHECK (taban_yazilan IS NULL OR taban_yazilan >= 0);
