-- 4893: doldurulan formu dolduran, onaylayabilen ve yönetici okur; şablon başka rollere ya da herkese açabilir.
-- Yalnız sütun ekler. Var olan şablonlar kapalı başlar: seçim unutulursa form açık kalmasın.
ALTER TABLE formlar_sablon
  ADD COLUMN goren_roller int[] NOT NULL DEFAULT '{}',
  ADD COLUMN herkes_gorur boolean NOT NULL DEFAULT false;
