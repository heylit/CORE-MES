-- 4141 a: şablon kaleminde rol ve o rolden kişi birlikte seçilebilir (görev kişiye gider, geri çevirince rolün havuzuna düşer).
-- Yalnız iki "ya kişi ya rol" kısıtı kalkar: veri silinmez ya da dönüşmez. Geri alma: iki kısıtı yeniden koymak (önce ikisi dolu satırlardan biri boşaltılır).
ALTER TABLE projeler_gorev_sablon_kalemi
  DROP CONSTRAINT projeler_gorev_sablon_kalemi_tek_yapan,
  DROP CONSTRAINT projeler_gorev_sablon_kalemi_tek_kontrol;
