-- 4827: fason dönüşünde girilen adet, işin firmadaki açık adedini aşarsa fazlası stoğa ve sayaca girmez; kaybolmasın diye kişinin
-- bildirimi olarak burada durur. Yalnız ekler: var olan veri değişmez.
CREATE TABLE uretim_emirleri_fason_fazla_bildirimi (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  is_emri_id int NOT NULL REFERENCES uretim_emirleri_is_emri,
  -- Dönüşün mal kabul satırı (stok modülünün kaydı, satin_alma_teslim gibi yabancı anahtarsız); satırın tek bildirimi olur.
  mal_kabul_satiri_id bigint NOT NULL CONSTRAINT uretim_emirleri_fason_fazla_bildirimi_satir_tek UNIQUE,
  -- Gönderilen eksi hesabı kapanan (dönen, hurda, firmada hatalı sayılan), belge yazılmadan önce.
  firmada_adet int NOT NULL CONSTRAINT uretim_emirleri_fason_fazla_bildirimi_firmada CHECK (firmada_adet >= 0),
  -- Kişinin belgede bu iş için girdiği toplam (sağlam ve hasarlı).
  girilen_adet int NOT NULL,
  fazla_adet int NOT NULL,
  kisi_id int NOT NULL REFERENCES kisi,
  zaman timestamptz NOT NULL,
  CONSTRAINT uretim_emirleri_fason_fazla_bildirimi_fark CHECK (fazla_adet > 0 AND fazla_adet = girilen_adet - firmada_adet)
);
CREATE INDEX uretim_emirleri_fason_fazla_bildirimi_is_emri_idx ON uretim_emirleri_fason_fazla_bildirimi (is_emri_id, id);

CREATE TRIGGER uretim_emirleri_fason_fazla_bildirimi_degismez BEFORE UPDATE OR DELETE ON uretim_emirleri_fason_fazla_bildirimi
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER uretim_emirleri_fason_fazla_bildirimi_bosaltilmaz BEFORE TRUNCATE ON uretim_emirleri_fason_fazla_bildirimi
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
