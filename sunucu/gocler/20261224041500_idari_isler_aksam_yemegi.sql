-- Akşam yemeği öğle sayısına karışmadan aynı bildirimde yazılır; bu satırdan önceki bildirimlerde bilinmediği için boştur.
ALTER TABLE idari_isler_yemek_bildirimi
  ADD COLUMN aksam_yemegi int CONSTRAINT idari_isler_yemek_bildirimi_aksam CHECK (aksam_yemegi BETWEEN 0 AND 999);
