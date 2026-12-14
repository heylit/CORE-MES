-- Arşive alınan emrin süren iş emri kapanır (4479 D3 a): "iptal" durumu başlama ve kapanış anını taşır, sağlam adedi yoktur
-- (sayım sayaç tablosundadır). Var olan satır değişmez.
ALTER TABLE uretim_emirleri_is_emri DROP CONSTRAINT uretim_emirleri_is_emri_durum;
ALTER TABLE uretim_emirleri_is_emri ADD CONSTRAINT uretim_emirleri_is_emri_durum CHECK (durum IN ('bekliyor', 'calisiyor', 'tamam', 'iptal'));
ALTER TABLE uretim_emirleri_is_emri DROP CONSTRAINT uretim_emirleri_is_emri_durum_alanlari;
ALTER TABLE uretim_emirleri_is_emri ADD CONSTRAINT uretim_emirleri_is_emri_durum_alanlari CHECK (CASE durum
    WHEN 'bekliyor' THEN baslama IS NULL AND bitis IS NULL AND saglam_adet IS NULL
    WHEN 'calisiyor' THEN baslama IS NOT NULL AND bitis IS NULL AND saglam_adet IS NULL
    WHEN 'iptal' THEN baslama IS NOT NULL AND bitis IS NOT NULL AND saglam_adet IS NULL
    ELSE baslama IS NOT NULL AND bitis IS NOT NULL AND saglam_adet IS NOT NULL END);
DROP INDEX uretim_emirleri_is_emri_istasyon_idx;
CREATE INDEX uretim_emirleri_is_emri_istasyon_idx ON uretim_emirleri_is_emri (istasyon_id) WHERE durum NOT IN ('tamam', 'iptal');
