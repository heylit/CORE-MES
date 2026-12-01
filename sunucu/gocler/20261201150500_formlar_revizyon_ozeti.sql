-- 4102-3: yayınlanan her revizyon ne değiştiğini söyler; önceki revizyonlarda özet yoktur (boş kalır), yeni yayında uç zorunlu tutar.
ALTER TABLE formlar_sablon_surumu
  ADD COLUMN degisiklik_ozeti text CONSTRAINT formlar_sablon_surumu_ozet_dolu CHECK (degisiklik_ozeti IS NULL OR btrim(degisiklik_ozeti) <> '');
