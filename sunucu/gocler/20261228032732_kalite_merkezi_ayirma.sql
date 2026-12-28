-- 4877 D3c: sınır dışı ölçümün doğru olduğu söylenince, son uygun ölçümden sonraki parçalar kalite kararına ayrılır. Yalnız ekleme:
-- üç yeni tablo. Var olan ölçüm ve cevaptan ayırma üretilmez.
CREATE TABLE kalite_merkezi_ayirma (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  olcum_id bigint NOT NULL CONSTRAINT kalite_merkezi_ayirma_olcum_tek UNIQUE CONSTRAINT kalite_merkezi_ayirma_olcum REFERENCES kalite_merkezi_olcum (id),
  kisi_id int NOT NULL REFERENCES kisi,
  zaman timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX kalite_merkezi_ayirma_kisi_idx ON kalite_merkezi_ayirma (kisi_id);

-- Ayrılamayan parça için kalite yeniden dener; ölçümün işi ya da makinesi yazılmamışsa seçer. Son deneme geçerlidir.
CREATE TABLE kalite_merkezi_ayirma_denemesi (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ayirma_id int NOT NULL CONSTRAINT kalite_merkezi_ayirma_denemesi_ayirma REFERENCES kalite_merkezi_ayirma (id),
  is_emri_id int REFERENCES uretim_emirleri_is_emri,
  makine_id int REFERENCES makine,
  -- Denemenin anındaki adetler; sonradan sayılan parça bunları büyütmez, bugünkü açık adet üretim sayımından okunur.
  gereken int NOT NULL CONSTRAINT kalite_merkezi_ayirma_denemesi_gereken_degeri CHECK (gereken >= 0),
  ayrilan int NOT NULL CONSTRAINT kalite_merkezi_ayirma_denemesi_ayrilan_degeri CHECK (ayrilan BETWEEN 0 AND gereken),
  kalan jsonb NOT NULL DEFAULT '[]' CONSTRAINT kalite_merkezi_ayirma_denemesi_kalan_bicimi CHECK (jsonb_typeof(kalan) = 'array'),
  neden text CONSTRAINT kalite_merkezi_ayirma_denemesi_neden_degeri CHECK (neden IN ('makine', 'isEmri', 'emirKapandi', 'parcaYok', 'hata')),
  kisi_id int NOT NULL REFERENCES kisi,
  zaman timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT kalite_merkezi_ayirma_denemesi_nedenli CHECK ((ayrilan = 0) = (neden IS NOT NULL))
);
CREATE INDEX kalite_merkezi_ayirma_denemesi_ayirma_idx ON kalite_merkezi_ayirma_denemesi (ayirma_id, id);
CREATE INDEX kalite_merkezi_ayirma_denemesi_is_emri_idx ON kalite_merkezi_ayirma_denemesi (is_emri_id, makine_id);

CREATE TABLE kalite_merkezi_ayirma_karari (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ayirma_id int NOT NULL CONSTRAINT kalite_merkezi_ayirma_karari_ayirma REFERENCES kalite_merkezi_ayirma (id),
  -- incelendi: ayrılamayan ya da başka yerde kalan parçaya bakıldığını yazar; ayrılan parçayı açmaz, adetsizdir.
  karar text NOT NULL CONSTRAINT kalite_merkezi_ayirma_karari_degeri CHECK (karar IN ('saglam', 'hatali', 'red', 'incelendi')),
  adet int CONSTRAINT kalite_merkezi_ayirma_karari_adet_degeri CHECK (adet > 0),
  gerekce text CONSTRAINT kalite_merkezi_ayirma_karari_gerekce_bicimi CHECK (btrim(gerekce) <> '' AND char_length(gerekce) <= 500),
  hatali_kaydi_id int REFERENCES uretim_emirleri_hatali_kaydi,
  ncr_kimlik text,
  kisi_id int NOT NULL REFERENCES kisi,
  zaman timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT kalite_merkezi_ayirma_karari_adetli CHECK ((karar = 'incelendi') = (adet IS NULL)),
  CONSTRAINT kalite_merkezi_ayirma_karari_hatali_kayitli CHECK ((karar = 'hatali') = (hatali_kaydi_id IS NOT NULL)),
  CONSTRAINT kalite_merkezi_ayirma_karari_red_ncrli CHECK ((karar = 'red') = (ncr_kimlik IS NOT NULL)),
  CONSTRAINT kalite_merkezi_ayirma_karari_gerekceli CHECK (karar <> 'incelendi' OR gerekce IS NOT NULL)
);
CREATE INDEX kalite_merkezi_ayirma_karari_ayirma_idx ON kalite_merkezi_ayirma_karari (ayirma_id, id);
CREATE INDEX kalite_merkezi_ayirma_karari_hatali_idx ON kalite_merkezi_ayirma_karari (hatali_kaydi_id) WHERE hatali_kaydi_id IS NOT NULL;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['kalite_merkezi_ayirma', 'kalite_merkezi_ayirma_denemesi', 'kalite_merkezi_ayirma_karari'] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme()', t || '_degismez', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme()', t || '_bosaltilmaz', t);
  END LOOP;
END $$;
