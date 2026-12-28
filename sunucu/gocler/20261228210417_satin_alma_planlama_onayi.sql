-- 5450: talebin 1. onayı (Planlama Müdürü). Gönderim satırı hangi onayın beklendiğini taşır; boş olan (göçten önce gönderilen talep dahil)
-- yalnız 2. onayı bekler. 1. onay ayrı tür değil gönderimdir: defterin son satırına bakan her yer talebi hâlâ onay bekliyor okur.
ALTER TABLE satin_alma_talep_onayi ADD COLUMN asama text;
ALTER TABLE satin_alma_talep_onayi ADD CONSTRAINT satin_alma_talep_onayi_asama CHECK (
  asama IS NULL OR (tur = 'gonder' AND asama IN ('planlama_bekliyor', 'planlama')) OR (tur = 'ret' AND asama = 'planlama' AND onay_kaldirma IS NULL));
-- Verilmiş 1. onay da karardır: vekaletle verilebilir, talebi açanın kendi onayı dört gözsüz işaretlenir.
ALTER TABLE satin_alma_talep_onayi DROP CONSTRAINT satin_alma_talep_onayi_vekalet_karar;
ALTER TABLE satin_alma_talep_onayi ADD CONSTRAINT satin_alma_talep_onayi_vekalet_karar CHECK (
  vekalet_id IS NULL OR tur <> 'gonder' OR asama IS NOT DISTINCT FROM 'planlama');
ALTER TABLE satin_alma_talep_onayi DROP CONSTRAINT satin_alma_talep_onayi_dort_gozsuz_onayda;
ALTER TABLE satin_alma_talep_onayi ADD CONSTRAINT satin_alma_talep_onayi_dort_gozsuz_onayda CHECK (
  NOT dort_gozsuz OR tur = 'onay' OR (tur = 'gonder' AND asama IS NOT DISTINCT FROM 'planlama'));
