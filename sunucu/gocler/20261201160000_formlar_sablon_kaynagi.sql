-- 4102-4: şablon nereden başladığını anar: bir temel şablon ailesi ya da başka şablonun yayınlanmış revizyonu (türetme). İkisi birden olmaz; eski şablonlarda boştur.
ALTER TABLE formlar_sablon
  ADD COLUMN temel text CONSTRAINT formlar_sablon_temel_dolu CHECK (temel IS NULL OR btrim(temel) <> ''),
  ADD COLUMN turedigi_surum_id int CONSTRAINT formlar_sablon_turedigi REFERENCES formlar_sablon_surumu (id),
  ADD CONSTRAINT formlar_sablon_tek_kaynak CHECK (temel IS NULL OR turedigi_surum_id IS NULL);
