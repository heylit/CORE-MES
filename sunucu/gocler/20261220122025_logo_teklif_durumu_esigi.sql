-- 4636 A (3a): teklif durumu gönderiminin ilk açıldığı an. Bundan önce reddedilen ya da eskiyen sürümün "onaylanmadı"sı Logo'ya yazılmaz.
CREATE TABLE logo_teklif_durumu_esigi (
  tek boolean PRIMARY KEY DEFAULT true CONSTRAINT logo_teklif_durumu_esigi_tek CHECK (tek),
  esik timestamptz NOT NULL
);
