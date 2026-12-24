-- 5010: emre elle verilen malzemenin (üretime sarf) bölünen işe geçen payı. Hareket ana işte kalır; pay, kimin kullanacağını söyler. Kayıt
-- değişmez ve silinmez: geri dönüş ters satırdır (geri). statu_id, işin parçayı ana işten hangi hâlde aldığıdır (boş: hammadde).
CREATE TABLE stok_elle_payi (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  malzeme_id int NOT NULL REFERENCES malzeme_katalog_karti (no),
  statu_id int REFERENCES recete_rota_statu (id),
  kaynak_emir_id int NOT NULL REFERENCES uretim_emri (id),
  hedef_emir_id int NOT NULL REFERENCES uretim_emri (id),
  miktar numeric(14,3) NOT NULL CONSTRAINT stok_elle_payi_miktar_arti CHECK (miktar > 0),
  geri boolean NOT NULL,
  neden text NOT NULL CONSTRAINT stok_elle_payi_neden_dolu CHECK (btrim(neden) <> '' AND length(neden) <= 200),
  kisi_id int NOT NULL REFERENCES kisi (id),
  zaman timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT stok_elle_payi_iki_emir CHECK (kaynak_emir_id <> hedef_emir_id)
);
CREATE INDEX stok_elle_payi_kaynak ON stok_elle_payi (kaynak_emir_id, malzeme_id);
CREATE INDEX stok_elle_payi_hedef ON stok_elle_payi (hedef_emir_id, malzeme_id);
CREATE TRIGGER stok_elle_payi_yalniz_ekleme BEFORE UPDATE OR DELETE ON stok_elle_payi
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER stok_elle_payi_bosaltilmaz BEFORE TRUNCATE ON stok_elle_payi
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
