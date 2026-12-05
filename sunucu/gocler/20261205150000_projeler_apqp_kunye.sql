-- 4205 D1 (kullanıcı kartı 04.12 "Böyle gelsin"): APQP künyesine SOP ve PPAP sunum tarihi, çapraz fonksiyonlu ekip (CFT).
-- Yalnız ekler: iki boş olabilen tarih sütunu ve yeni boş tablo; var olan APQP kayıtlarında tarih yoktur, ekip boştur.

ALTER TABLE projeler_apqp
  ADD COLUMN sop_tarihi date,
  ADD COLUMN ppap_sunum_tarihi date;

-- Ekip üyesi alanıyla (tasarım, üretim, planlama, kalite, satın alma) yazılır; aynı kişi iki alanda olabilir. Lider projede tektir.
-- Künye kaydedilince ekip baştan yazılır (APQP sürümü artar); geçmiş tutulmaz.
CREATE TABLE projeler_apqp_ekip (
  proje_id int NOT NULL CONSTRAINT projeler_apqp_ekip_apqp REFERENCES projeler_apqp (proje_id),
  alan text NOT NULL CONSTRAINT projeler_apqp_ekip_alan CHECK (alan IN ('tasarim', 'uretim', 'planlama', 'kalite', 'satin-alma')),
  kisi_id int NOT NULL CONSTRAINT projeler_apqp_ekip_kisi REFERENCES kisi (id),
  lider boolean NOT NULL DEFAULT false,
  PRIMARY KEY (proje_id, alan, kisi_id)
);
CREATE UNIQUE INDEX projeler_apqp_ekip_tek_lider ON projeler_apqp_ekip (proje_id) WHERE lider;
CREATE INDEX projeler_apqp_ekip_kisi_idx ON projeler_apqp_ekip (kisi_id);
