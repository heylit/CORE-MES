-- 5459: müşterinin malzemesi maliyete sıfır girer; donmuş tutar tek sayı olduğu için bunun izi ayrı sütunda durur. Boş: göçten önce donduruldu.
ALTER TABLE proje_maliyet_malzeme_defteri ADD COLUMN musteri_malzemesi boolean;
