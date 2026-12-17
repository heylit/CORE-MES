-- 4584: SmartES'te olmayan CORE projesi tanım olarak açılır; tanım izi istasyon ve stokla aynı tabloda, tur 'proje' (tmi_id = CORE proje kimliği).
ALTER TABLE smartes_tanim_giden DROP CONSTRAINT smartes_tanim_giden_tur;
ALTER TABLE smartes_tanim_giden ADD CONSTRAINT smartes_tanim_giden_tur CHECK (tur IN ('istasyon', 'stok', 'proje'));
