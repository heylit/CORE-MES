-- Siparişten fazla sevkin onayı (4819): kalem yazılırken görülen sayılar, onaylayan ve zaman. Yeni tablo; dolu tablo değişmez. Bir kalem
-- birden çok kez onaylanabilir (çıkışı geri alınıp daha çok adetle çıkan), bu yüzden kalemin sütunu değil ayrı satırdır.
CREATE TABLE sevkiyat_fazla_onayi (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  bekleyen_id int NOT NULL CONSTRAINT sevkiyat_fazla_onayi_bekleyen REFERENCES sevkiyat_bekleyen (id),
  -- Satış siparişi satırı ve teslim takvimi satırı; sevkiyat_bekleyen'deki gibi yabancı anahtar yok (takvim satırı silinebilir, onay kalır).
  satis_siparis_satiri_id int NOT NULL,
  satis_takvim_id int,
  siparis_adedi numeric(18, 4) NOT NULL,
  onceki_adet numeric(18, 4) NOT NULL,
  simdiki_adet numeric(18, 4) NOT NULL,
  fazla_adet numeric(18, 4) NOT NULL CONSTRAINT sevkiyat_fazla_onayi_fazla CHECK (fazla_adet > 0),
  -- Onayda sayılan kalemler: aynı fazla bu kalemlerin sonraki adımında (depo çıkışı) yeniden sorulmaz.
  kapsanan_kalemler int[] NOT NULL CONSTRAINT sevkiyat_fazla_onayi_kapsam CHECK (bekleyen_id = ANY (kapsanan_kalemler)),
  kisi_id int NOT NULL CONSTRAINT sevkiyat_fazla_onayi_kisi REFERENCES kisi (id),
  zaman timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sevkiyat_fazla_onayi_bekleyen_dizini ON sevkiyat_fazla_onayi (bekleyen_id);
CREATE INDEX sevkiyat_fazla_onayi_satir_dizini ON sevkiyat_fazla_onayi (satis_siparis_satiri_id);
CREATE TRIGGER sevkiyat_fazla_onayi_yalniz_ekleme BEFORE UPDATE OR DELETE ON sevkiyat_fazla_onayi
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER sevkiyat_fazla_onayi_bosaltilmaz BEFORE TRUNCATE ON sevkiyat_fazla_onayi
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
