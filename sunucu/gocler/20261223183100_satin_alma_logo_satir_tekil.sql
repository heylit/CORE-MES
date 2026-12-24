-- 4763 (Risk K1): Logo'dan alınan siparişe sonradan satır eklenir; aynı Logo satırı bir siparişe iki kez girmesin. Yalnız dizin ekler, veri değişmez.
CREATE UNIQUE INDEX satin_alma_siparis_satiri_logo_ref_tek ON satin_alma_siparis_satiri (talep_id, teklif_id, logo_satir_ref) WHERE logo_satir_ref IS NOT NULL;
