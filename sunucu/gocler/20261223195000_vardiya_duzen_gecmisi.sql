-- Vardiya düzeni (saat, mola, hafta matrisi, kişi vardiyası, ofis günleri) değişince geçmiş günün planlı süresi ve OEE'si değişmesin:
-- her satır son_gun dahil geçerli olan düzendir, düzeni değiştiren komut yazmadan önce ekler. Satırı olmayan geçmiş bugünkü düzeni okur.
CREATE TABLE vardiya_duzen_gecmisi (
  son_gun date PRIMARY KEY,
  duzen jsonb NOT NULL CONSTRAINT vardiya_duzen_gecmisi_nesne CHECK (jsonb_typeof(duzen) = 'object'),
  kaydedildi timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER vardiya_duzen_gecmisi_yalniz_ekleme BEFORE UPDATE OR DELETE ON vardiya_duzen_gecmisi
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER vardiya_duzen_gecmisi_bosaltma BEFORE TRUNCATE ON vardiya_duzen_gecmisi
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
