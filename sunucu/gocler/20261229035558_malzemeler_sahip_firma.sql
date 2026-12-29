-- 5459: müşterinin gönderdiği malzemenin kartı kimin malı olduğunu taşır; jsonb içindeki kimlik yabancı anahtar olamaz, bağ ayrı sütundadır.
-- Var olan kartlar boş kalır: sahibi yazılmamış kart bugünkü kuralla çalışır.
ALTER TABLE malzeme_katalog_karti
  ADD COLUMN sahip_firma_id int CONSTRAINT malzeme_katalog_karti_sahip_firma REFERENCES musteri_tedarikci_firma (id);
