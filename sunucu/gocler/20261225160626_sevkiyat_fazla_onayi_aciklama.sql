-- 4827: "Fazla doğru" diyen kişinin isteğe bağlı notu. Var olan onaylar değişmez; not boş kalır.
ALTER TABLE sevkiyat_fazla_onayi
  ADD COLUMN aciklama text CONSTRAINT sevkiyat_fazla_onayi_aciklama CHECK (btrim(aciklama) = aciklama AND length(aciklama) BETWEEN 1 AND 500);
