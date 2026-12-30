-- 5682: ölçüm, adımın kaçıncı parçasında ve bölünmüş işin hangi partisinde yapıldığını taşır; üretim emrinin kalite sayfası parçaları bununla sayar.
-- Yalnız ekleme: iki sütun da boş olabilir, eski satır doldurulmaz. Parti iş emrine göredir; iş emri yazılmamış ölçümün partisi olmaz.
ALTER TABLE kalite_merkezi_olcum
  ADD COLUMN parca_sirasi int CONSTRAINT kalite_merkezi_olcum_parca_sirasi CHECK (parca_sirasi > 0),
  ADD COLUMN parti int CONSTRAINT kalite_merkezi_olcum_parti CHECK (parti > 0),
  ADD CONSTRAINT kalite_merkezi_olcum_parti_adimli CHECK (parti IS NULL OR is_emri_id IS NOT NULL);
