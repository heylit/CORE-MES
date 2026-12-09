-- 4323 Risk n1: iptal edilmiş parti emrine bağlı teslim takvimi satırı siparişten çıkarılabilsin; satır silinince emrin bağı boşalır.
-- İptal dışı emre bağlı satırı siparişler silmeden önce 409 ile durdurur; veri temizliği bağı boşalacak kaydı olan kökü kilitler.
-- Veri değişmez: yalnız anahtarın silme davranışı değişir.
ALTER TABLE uretim_emri
  DROP CONSTRAINT uretim_emri_siparis_takvim,
  ADD CONSTRAINT uretim_emri_siparis_takvim FOREIGN KEY (siparis_takvim_id) REFERENCES siparisler_teslim_takvimi (id) ON DELETE SET NULL;
