-- 4516 a: satış teklifi de belge e-postasıyla müşteriye gider; belge türü kısıtı yalnız genişler, var olan satırlar değişmez.
ALTER TABLE bildirim_belge_sablonu DROP CONSTRAINT bildirim_belge_sablonu_tur_gecerli;
ALTER TABLE bildirim_belge_sablonu ADD CONSTRAINT bildirim_belge_sablonu_tur_gecerli
  CHECK (belge_turu IN ('teklif-talebi', 'siparis-emri', 'satis-teklifi'));
ALTER TABLE bildirim_belge_gonderimi DROP CONSTRAINT bildirim_belge_gonderimi_tur_gecerli;
ALTER TABLE bildirim_belge_gonderimi ADD CONSTRAINT bildirim_belge_gonderimi_tur_gecerli
  CHECK (belge_turu IN ('teklif-talebi', 'siparis-emri', 'satis-teklifi'));
