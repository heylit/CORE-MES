-- 4089 a (elle bağlama): ortak alternatif kartı bir kez yazılır, malzeme kartlarına elle bağlanır. Bağlı malzemenin alternatif kartı
-- (veride set) ortak kartın içeriğini taşır; ortak kart değişince bağlı setler aynı işlemde yeniden yazılır, motor seti okumaya devam eder.
-- Ayır bağı kaldırır, set o anki haliyle malzemenin kendi kartı kalır. Yalnız ekleyen göç: iki tablo ve boş olabilen bir sütun; veri değişmez.

CREATE TABLE malzeme_ortak_alternatif_karti (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ad text NOT NULL CONSTRAINT malzeme_ortak_alternatif_karti_ad CHECK (btrim(ad) = ad AND ad <> '' AND length(ad) <= 80),
  tur text NOT NULL CONSTRAINT malzeme_ortak_alternatif_karti_tur CHECK (tur IN ('tam', 'ust', 'sartli')),
  kullanim_yerleri text[] NOT NULL CONSTRAINT malzeme_ortak_alternatif_karti_yerler
    CHECK (cardinality(kullanim_yerleri) BETWEEN 1 AND 3 AND kullanim_yerleri <@ ARRAY['talep', 'satin_alma', 'uretim']),
  notu text CONSTRAINT malzeme_ortak_alternatif_karti_notu CHECK (notu IS NULL OR (btrim(notu) = notu AND notu <> '' AND length(notu) <= 300)),
  surum int NOT NULL DEFAULT 1,
  guncelleyen_kisi_id int NOT NULL REFERENCES kisi,
  guncelleme timestamptz NOT NULL DEFAULT now()
);
-- Listede ad ile seçilir; aynı adla iki ortak kart karışır. Türkçe harfler 4045 kalıbıyla küçültülür (İ ve I aynı sayılır).
CREATE UNIQUE INDEX malzeme_ortak_alternatif_karti_ad_tek ON malzeme_ortak_alternatif_karti (lower(translate(ad, 'IİıŞĞÜÖÇ', 'iiişğüöç')));

-- Set niteliğiyle aynı biçim (3593 kipleri): Birebir ve Pay bağlı her malzemenin kendi değerini izler.
CREATE TABLE malzeme_ortak_alternatif_karti_niteligi (
  kart_id int NOT NULL REFERENCES malzeme_ortak_alternatif_karti ON DELETE CASCADE,
  nitelik text NOT NULL CONSTRAINT malzeme_ortak_alternatif_karti_niteligi_nitelik
    CHECK (nitelik IN ('form', 'kalite', 'durum', 'standart', 'yuzey', 'islem', 'd', 's', 'a', 'b', 't', 'D', 'h', 'l')),
  kip text CONSTRAINT malzeme_ortak_alternatif_karti_niteligi_kip CHECK (kip IN ('birebir', 'pay', 'aralik')),
  degerler text[],
  alt numeric(10, 3) CONSTRAINT malzeme_ortak_alternatif_karti_niteligi_alt CHECK (alt >= 0 AND alt <= 100000),
  ust numeric(10, 3) CONSTRAINT malzeme_ortak_alternatif_karti_niteligi_ust CHECK (ust >= 0 AND ust <= 100000),
  pay_alt numeric(10, 3) CONSTRAINT malzeme_ortak_alternatif_karti_niteligi_pay_alt CHECK (pay_alt >= 0 AND pay_alt <= 100000),
  pay_ust numeric(10, 3) CONSTRAINT malzeme_ortak_alternatif_karti_niteligi_pay_ust CHECK (pay_ust >= 0 AND pay_ust <= 100000),
  PRIMARY KEY (kart_id, nitelik),
  CONSTRAINT malzeme_ortak_alternatif_karti_niteligi_bicim CHECK (
    (nitelik IN ('form', 'kalite', 'durum', 'standart', 'yuzey', 'islem') AND alt IS NULL AND ust IS NULL AND pay_alt IS NULL AND pay_ust IS NULL
      AND ((kip IS NULL AND degerler IS NOT NULL AND cardinality(degerler) BETWEEN 1 AND 40) OR (kip = 'birebir' AND degerler IS NULL)))
    OR (nitelik NOT IN ('form', 'kalite', 'durum', 'standart', 'yuzey', 'islem') AND degerler IS NULL AND (
      ((kip IS NULL OR kip = 'aralik') AND (alt IS NOT NULL OR ust IS NOT NULL) AND pay_alt IS NULL AND pay_ust IS NULL)
      OR (kip = 'birebir' AND alt IS NULL AND ust IS NULL AND pay_alt IS NULL AND pay_ust IS NULL)
      OR (kip = 'pay' AND alt IS NULL AND ust IS NULL AND pay_alt IS NOT NULL AND pay_ust IS NOT NULL)))),
  CONSTRAINT malzeme_ortak_alternatif_karti_niteligi_sira CHECK (alt IS NULL OR ust IS NULL OR alt <= ust)
);

-- Boş: malzemenin kendi kartı. Ortak kart, bağlı set kalırken silinmez (servis önce ayırır).
ALTER TABLE malzeme_alternatif_seti
  ADD COLUMN ortak_kart_id int CONSTRAINT malzeme_alternatif_seti_ortak_kart REFERENCES malzeme_ortak_alternatif_karti (id);
-- Aynı ortak kart bir malzemeye bir kez bağlanır.
CREATE UNIQUE INDEX malzeme_alternatif_seti_ortak_tek ON malzeme_alternatif_seti (ana_no, ortak_kart_id) WHERE ortak_kart_id IS NOT NULL;

CREATE TRIGGER malzeme_ortak_alternatif_karti_degisiklik AFTER INSERT OR UPDATE OR DELETE ON malzeme_ortak_alternatif_karti
  FOR EACH ROW EXECUTE FUNCTION denetim_degisiklik_yaz('id', 'surum', 'guncelleme', 'guncelleyen_kisi_id');
CREATE TRIGGER malzeme_ortak_alternatif_karti_niteligi_degisiklik AFTER INSERT OR UPDATE OR DELETE ON malzeme_ortak_alternatif_karti_niteligi
  FOR EACH ROW EXECUTE FUNCTION denetim_degisiklik_yaz('kart_id,nitelik');
