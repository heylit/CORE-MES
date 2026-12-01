-- 4068: emre bağlı fason hizmet siparişinin alımı depoda dönen parçanın emriyle beklenir; alım kalemi emri yalnız fason adımıyla (is_emri_id) taşır.
-- Yalnız CHECK genişler: var olan satır değişmez, silinmez (hepsi eski koşulu sağlar). Sipariş satırı silinince (kalem siparişten
-- çıkar) bekleyen kayıt silmeyi durdurmaz, bağı boşalır; açık kayıt alım eşitlemesinde kaldırılır, işteki kayıt işte kalır.
ALTER TABLE sevkiyat_bekleyen
  DROP CONSTRAINT sevkiyat_bekleyen_kaynak_alanlari,
  ADD CONSTRAINT sevkiyat_bekleyen_kaynak_alanlari CHECK (
    (kaynak = 'urun' AND uretim_emri_id IS NOT NULL AND fason_hareket_id IS NULL AND talep_id IS NULL)
    OR (kaynak = 'fason' AND uretim_emri_id IS NOT NULL AND (fason_hareket_id IS NOT NULL OR is_emri_id IS NOT NULL) AND talep_id IS NULL AND firma_id IS NOT NULL)
    OR (kaynak = 'fason-donus' AND uretim_emri_id IS NOT NULL AND is_emri_id IS NOT NULL AND gidis_bekleyen_id IS NOT NULL AND fason_hareket_id IS NULL AND talep_id IS NULL AND firma_id IS NOT NULL)
    OR (kaynak = 'alim' AND talep_id IS NOT NULL AND (uretim_emri_id IS NULL OR is_emri_id IS NOT NULL) AND fason_hareket_id IS NULL)
    OR (kaynak = 'elle' AND firma_id IS NOT NULL AND aciklama IS NOT NULL AND uretim_emri_id IS NULL AND fason_hareket_id IS NULL AND talep_id IS NULL)
    OR (kaynak = 'siparis' AND satis_siparis_satiri_id IS NOT NULL AND firma_id IS NOT NULL AND malzeme_no IS NOT NULL AND adet IS NOT NULL
      AND uretim_emri_id IS NULL AND fason_hareket_id IS NULL AND talep_id IS NULL)
  ),
  DROP CONSTRAINT sevkiyat_bekleyen_siparis_satiri,
  ADD CONSTRAINT sevkiyat_bekleyen_siparis_satiri FOREIGN KEY (siparis_satiri_id) REFERENCES satin_alma_siparis_satiri (id) ON DELETE SET NULL;
