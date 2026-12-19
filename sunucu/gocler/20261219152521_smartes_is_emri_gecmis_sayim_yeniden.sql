-- 4622: alınmış satırın okunan kaydı adıma operasyon koduyla bağlanamadığı için 4619'un geçmiş okuması kayıtları yazmadan ilerledi; emri açık
-- satırlarda okuma bir kez baştan alınır. Kayıt SmartES kimliğiyle tekildir (uretim_sayimi_kaynak_tekil), yeniden okuma çift saymaz.
UPDATE smartes_is_emri a
   SET gecmis_sayim_imlec = NULL, gecmis_sayim_bitti = NULL, gecmis_sayim_hata = NULL
 WHERE a.durum = 'alindi' AND a.adim_id IS NOT NULL
   AND (a.gecmis_sayim_imlec IS NOT NULL OR a.gecmis_sayim_bitti IS NOT NULL OR a.gecmis_sayim_hata IS NOT NULL)
   AND EXISTS (SELECT 1 FROM uretim_emirleri_is_emri i JOIN uretim_emri e ON e.id = i.uretim_emri_id
                WHERE i.id = a.adim_id AND e.durum IN ('planli', 'basladi'));
