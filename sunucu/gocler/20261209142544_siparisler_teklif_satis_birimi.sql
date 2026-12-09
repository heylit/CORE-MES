-- 4341: teklif kalemi de satış biriminde (3996 a sipariş birimi) girilebilir. Siparişteki gibi kalemin miktarı ve fiyatı kartın
-- (ya da kartsız kalemin) biriminde kalır; seçilen birim, girilen miktar ve kayıt anındaki katsayı kalemde, satış biriminde girilen
-- fiyat sürüm fiyatında ayrıca tutulur. Yalnız ekleme: var olan satırlar boş kalır (= temel birim). Sütunlar 4341 D4'te dolar.
ALTER TABLE siparisler_teklif_satiri
  ADD COLUMN siparis_birimi_id int CONSTRAINT siparisler_teklif_satiri_siparis_birimi REFERENCES siparisler_siparis_birimi (id),
  ADD COLUMN birim_miktari numeric(14, 3) CONSTRAINT siparisler_teklif_satiri_birim_miktari CHECK (birim_miktari > 0),
  ADD COLUMN birim_katsayisi numeric(14, 6) CONSTRAINT siparisler_teklif_satiri_birim_katsayisi CHECK (birim_katsayisi > 0),
  ADD CONSTRAINT siparisler_teklif_satiri_birim_butun CHECK (
    (siparis_birimi_id IS NULL AND birim_miktari IS NULL AND birim_katsayisi IS NULL)
    OR (siparis_birimi_id IS NOT NULL AND birim_miktari IS NOT NULL AND birim_katsayisi IS NOT NULL));

-- Sürüm fiyatı yalnız eklenir (yalniz_ekleme tetikleyicisi); sütun eklemek satırları değiştirmez.
ALTER TABLE siparisler_teklif_fiyati
  ADD COLUMN birim_fiyati numeric(17, 4) CONSTRAINT siparisler_teklif_fiyati_birim_fiyati CHECK (birim_fiyati >= 0);
