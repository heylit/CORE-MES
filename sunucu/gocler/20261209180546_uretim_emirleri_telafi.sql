-- 4322 a: hurda ve red sonrası eksik adedi yeniden üreten "Telafi" emri. Emir türü listesi genişler (var olan satır değişmez); telafi emri
-- kaynak (kök) emrine bağlıdır: kaynaksız telafi kimliksiz kayıttır, kısıt durdurur. Kalem partisi, rota türü, tür değişimi ve şablon
-- süzgeci kısıtları değişmez: telafi yalnız kendi açılış ucundan doğar, rotası kaynak emrin rota revizyonudur.

ALTER TABLE uretim_emri DROP CONSTRAINT uretim_emri_emir_turu;
ALTER TABLE uretim_emri ADD CONSTRAINT uretim_emri_emir_turu
  CHECK (emir_turu IN ('seri', 'fai', 'numune', 'prototip', 'stok', 'rework', 'bakim_deneme', 'fason', 'telafi'));

ALTER TABLE uretim_emri
  ADD COLUMN telafi_kaynak_emir_id int CONSTRAINT uretim_emri_telafi_kaynak REFERENCES uretim_emri (id),
  ADD CONSTRAINT uretim_emri_telafi_kaynakli CHECK (emir_turu <> 'telafi' OR telafi_kaynak_emir_id IS NOT NULL);

CREATE INDEX uretim_emri_telafi_kaynak_dizini ON uretim_emri (telafi_kaynak_emir_id) WHERE telafi_kaynak_emir_id IS NOT NULL;
