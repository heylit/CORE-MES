-- 4205 D2 (kullanıcı kartı 04.12 "Böyle gelsin"): APQP takip satırı göreve bağlanır; satırın sorumlusu, hedefi, gerçekleşeni ve
-- yüzdesi görevden okunur. Görev belge no ve revizyonu ile risk notunu taşır. Şablon kalemi ya hazırlık maddesine ya APQP satırına
-- bağlanır, ikisine birden değil. Yalnız ekler: boş olabilen sütunlar ve kısıtlar; var olan satırlarda hepsi boştur.

ALTER TABLE projeler_gorev
  ADD COLUMN apqp_teslimat text CONSTRAINT projeler_gorev_apqp_teslimat_bicim CHECK (apqp_teslimat ~ '^[a-z][a-z0-9-]{0,39}$'),
  ADD COLUMN kanit_no text CONSTRAINT projeler_gorev_kanit_no_bicim CHECK (btrim(kanit_no) = kanit_no AND length(kanit_no) BETWEEN 1 AND 60),
  ADD COLUMN kanit_rev text CONSTRAINT projeler_gorev_kanit_rev_bicim CHECK (btrim(kanit_rev) = kanit_rev AND length(kanit_rev) BETWEEN 1 AND 20),
  ADD COLUMN risk_notu text CONSTRAINT projeler_gorev_risk_notu_bicim CHECK (btrim(risk_notu) = risk_notu AND length(risk_notu) BETWEEN 1 AND 500),
  ADD CONSTRAINT projeler_gorev_apqp_hazirlik_degil CHECK (apqp_teslimat IS NULL OR hazirlik_maddesi IS NULL);
-- Projede bir APQP satırının tek açık görevi olur; iptal edilen görevin yerine yenisi bağlanabilir.
CREATE UNIQUE INDEX projeler_gorev_apqp_tekil ON projeler_gorev (proje_id, apqp_teslimat) WHERE apqp_teslimat IS NOT NULL AND durum <> 'iptal';

ALTER TABLE projeler_gorev_sablon_kalemi
  ADD COLUMN apqp_teslimat text CONSTRAINT projeler_gorev_sablon_kalemi_apqp_bicim CHECK (apqp_teslimat ~ '^[a-z][a-z0-9-]{0,39}$'),
  ADD CONSTRAINT projeler_gorev_sablon_kalemi_apqp_hazirlik_degil CHECK (apqp_teslimat IS NULL OR hazirlik_maddesi IS NULL);
