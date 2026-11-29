-- 3924 (karar a): Teslim penceresinden sepete atılan satır malzeme isteğini taşır; sepet istasyona teslim edilince istek o teslimle karşılanır.
-- stok_sepet_satiri dolu olabilir: boş olabilen tek sütun eklenir, satırlar değişmez. İstek silinmez (iptal durumdur); yine de bağ düşer.
ALTER TABLE stok_sepet_satiri
  ADD COLUMN istek_id int CONSTRAINT stok_sepet_satiri_istek_var REFERENCES stok_malzeme_istegi ON DELETE SET NULL;
