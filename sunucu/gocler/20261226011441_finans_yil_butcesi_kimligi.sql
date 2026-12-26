-- 4947 madde 22, dilim 4 (K2): bütçe sürümünün yılı, numarası, hazırlayanı ve açılış anı hiç değişmez. Onaylı yıl ve "hazırlayan onaylayamaz"
-- kuralı bu alanlardan okunur; yalnız eşzamanlılık sayacı (surum) güncellenir.
CREATE TRIGGER finans_yil_butcesi_kimlik BEFORE UPDATE OF yil, surum_no, hazirlayan_id, olusturma OR DELETE ON finans_yil_butcesi
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
