-- Bu göç koşarken SmartES'te açık duran işlerden CORE'da kapanmış olanlar kendiliğinden kapatılmaz: sayıları bilinmiyor, kişi listeden seçer.
-- Hangisinin kapanmış olduğunu gönderim turu bilir; hâlâ yürüyen işin satırını ilk turda siler.
CREATE TABLE smartes_eski_acik (
  is_emri_id int PRIMARY KEY CONSTRAINT smartes_eski_acik_giden REFERENCES smartes_giden (is_emri_id) ON DELETE CASCADE,
  -- Kişinin kapatmayı istediği an; boşsa iş SmartES'te açık kalır.
  istendi timestamptz
);
INSERT INTO smartes_eski_acik (is_emri_id)
  SELECT is_emri_id FROM smartes_giden WHERE durum <> 'kapandi' AND ozet IS NOT NULL AND smartes_id IS NULL;
