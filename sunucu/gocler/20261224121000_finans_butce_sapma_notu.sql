-- 4947 madde 22, dilim 5: bütçesini aşan kalemin nedeni ve önlemi. Not yalnız eklenir, son kayıt geçerlidir; yazıldığı andaki birikimli
-- bütçe, gerçekleşen ve bütçe sürümü yanında durur ki tutar sonradan değişince notun neye göre yazıldığı bilinsin.
CREATE TABLE finans_butce_sapma_notu (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  yil smallint NOT NULL CONSTRAINT finans_butce_sapma_notu_yil CHECK (yil BETWEEN 2027 AND 2100),
  ay smallint NOT NULL CONSTRAINT finans_butce_sapma_notu_ay CHECK (ay BETWEEN 1 AND 12),
  -- Bütün birimlerin toplamına yazılan not birim taşımaz; birimi de bütünü de olmayan not "Şirket geneli" satırınındır.
  butun_birimler boolean NOT NULL,
  birim_no int REFERENCES ik_departman (no),
  kalem text NOT NULL CONSTRAINT finans_butce_sapma_notu_kalem
    CHECK (kalem IN ('gelir', 'uretim_maliyeti', 'personel', 'egitim', 'bakim_kalibrasyon', 'genel_yonetim', 'yatirim')),
  neden text NOT NULL CONSTRAINT finans_butce_sapma_notu_neden CHECK (length(btrim(neden)) BETWEEN 3 AND 500),
  onlem text CONSTRAINT finans_butce_sapma_notu_onlem CHECK (length(btrim(onlem)) BETWEEN 3 AND 500),
  butce_id int NOT NULL REFERENCES finans_yil_butcesi (id),
  butce numeric(18,2) NOT NULL,
  gerceklesen numeric(18,2) NOT NULL,
  kisi_id int NOT NULL REFERENCES kisi (id),
  zaman timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT finans_butce_sapma_notu_kapsam CHECK (NOT (butun_birimler AND birim_no IS NOT NULL)),
  CONSTRAINT finans_butce_sapma_notu_gelir CHECK (kalem <> 'gelir' OR butun_birimler)
);
CREATE INDEX finans_butce_sapma_notu_yil_ay ON finans_butce_sapma_notu (yil, ay, id DESC);
CREATE TRIGGER finans_butce_sapma_notu_yalniz_ekleme BEFORE UPDATE OR DELETE ON finans_butce_sapma_notu FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER finans_butce_sapma_notu_bosaltilmaz BEFORE TRUNCATE ON finans_butce_sapma_notu FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
