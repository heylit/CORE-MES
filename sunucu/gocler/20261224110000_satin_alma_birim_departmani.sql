-- 4947 madde 22, dilim 4: satın alma birimi yıl bütçesini İK departmanından okur. Boşsa aynı adlı departman okunur; bir departman tek birimindir.
ALTER TABLE satin_alma_birim ADD COLUMN departman_no int CONSTRAINT satin_alma_birim_departman REFERENCES ik_departman (no);
CREATE UNIQUE INDEX satin_alma_birim_departman_tek ON satin_alma_birim (departman_no) WHERE departman_no IS NOT NULL;

-- Birimin eski yıllık tutarında yıl yoktur: yıl bütçesi onaylanınca o günkü tutarlar önceki yılın kaydı olarak olduğu gibi saklanır,
-- sonradan yazılan tutar geçmiş yılın ekranını değiştirmez. Onayı geri alınıp tutarı düzeltilen, bitmemiş yılın kaydı yeniden alınır; en büyük
-- kayıt numarası geçerlidir. Birim silinebildiği için adıyla durur, bağ yoktur.
CREATE TABLE satin_alma_birim_butce_kaydi (
  yil smallint NOT NULL CONSTRAINT satin_alma_birim_butce_kaydi_yil CHECK (yil BETWEEN 2026 AND 2100),
  kayit_no int NOT NULL CONSTRAINT satin_alma_birim_butce_kaydi_no CHECK (kayit_no > 0),
  birim text NOT NULL CONSTRAINT satin_alma_birim_butce_kaydi_birim CHECK (btrim(birim) <> ''),
  yillik_butce numeric(18,2) NOT NULL CONSTRAINT satin_alma_birim_butce_kaydi_tutar CHECK (yillik_butce >= 0),
  olusturma timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (yil, kayit_no, birim)
);
CREATE TRIGGER satin_alma_birim_butce_kaydi_yalniz_ekleme BEFORE UPDATE OR DELETE ON satin_alma_birim_butce_kaydi FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
