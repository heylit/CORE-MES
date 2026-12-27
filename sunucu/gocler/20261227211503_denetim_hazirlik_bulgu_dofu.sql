-- 4881 D3a: iç denetim bitince her "uygun değil" cevap Kalite Merkezi'nde DÖF açar; açılan DÖF'ün kimliği cevapta durur ki sonradan silinen DÖF
-- ile bu göçten önce bitmiş denetim ayrılsın. Yalnız ekleme: var olan satırda boştur, geriye dönük DÖF açılmaz.
ALTER TABLE denetim_hazirlik_cevap ADD COLUMN dof_kimlik text
  CONSTRAINT denetim_hazirlik_cevap_dof_bulguda CHECK (dof_kimlik IS NULL OR (sonuc = 'uygun_degil' AND dof_kimlik <> ''));
