-- 4531 D3c: alınan SmartES satırının CORE adımı. SmartES makine kayıtları (iş emri no) bu bağla SmartES emrinin adımına yazılır;
-- yalnız alınmış satırda dolu. Bağ alım turunda yazılır (adım uretim-emirleri'nde, yabancı anahtar yok: adım silinirse bağ kopuk kalır).
ALTER TABLE smartes_is_emri ADD COLUMN adim_id int CONSTRAINT smartes_is_emri_adim_id CHECK (adim_id IS NULL OR (adim_id > 0 AND durum = 'alindi'));
CREATE INDEX smartes_is_emri_alinan_no ON smartes_is_emri (smartes_no) WHERE adim_id IS NOT NULL;
