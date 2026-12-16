-- 4516 a (M2): sipariş formu, teklif formunun şablon kütüphanesini paylaşır. Tür sütunu var olan satırları 'teklif' bırakır (veri
-- değişmez); varsayılan tür başına tektir. Siparişe özel form metni boş başlar; boşsa siparişin türündeki varsayılan şablon basılır.
ALTER TABLE siparisler_teklif_formu_sablonu ADD COLUMN tur text NOT NULL DEFAULT 'teklif'
  CONSTRAINT siparisler_teklif_formu_sablonu_tur CHECK (tur IN ('teklif', 'siparis'));
DROP INDEX siparisler_teklif_formu_sablonu_tek_varsayilan;
CREATE UNIQUE INDEX siparisler_teklif_formu_sablonu_tek_varsayilan ON siparisler_teklif_formu_sablonu (tur) WHERE varsayilan;

ALTER TABLE siparisler_siparis ADD COLUMN form_metni jsonb
  CONSTRAINT siparisler_siparis_form_metni CHECK (form_metni IS NULL OR jsonb_typeof(form_metni) = 'object');

-- Hazır sipariş şablonu bugünkü sipariş onayı PDF'inin başlığı ve imza kutularıyla başlar.
INSERT INTO siparisler_teklif_formu_sablonu (ad, dil, varsayilan, tur, icerik) VALUES
  ('Standart sipariş onayı', 'tr', true, 'siparis', jsonb_build_object(
    'baslik', 'SİPARİŞ ONAYI',
    'giris', E'Sayın {YETKILI},\n{SIPARIS_NO} numaralı siparişiniz aşağıdaki kalem ve şartlarla kabul edilmiştir.',
    'sartlar', jsonb_build_array('Fiyatlarımıza KDV dahil değildir.', 'Teslim yeri fabrikamızdır (EXW).'),
    'imza1', 'Hazırlayan', 'imza2', 'Müşteri onayı', 'alt', ''));
