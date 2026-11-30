-- 3908: onaylı ECO'su olmadan yürürlüğe giren revizyon, engel devreye girene dek iç olay günlüğüne yazılır. Yalnız CHECK genişler.
ALTER TABLE degisiklik_yonetimi_olay DROP CONSTRAINT degisiklik_yonetimi_olay_tur_degeri;
ALTER TABLE degisiklik_yonetimi_olay ADD CONSTRAINT degisiklik_yonetimi_olay_tur_degeri CHECK (tur IN (
  'talep_gonderildi', 'etki_analizi', 'musteri_onayi_istendi', 'emir_acildi', 'revizyon_yayinlandi', 'gecerlilik', 'karar_onerildi',
  'emir_karari', 'stok_karari', 'emir_karantinada', 'rework_istendi', 'sapma_acildi', 'fai_onaylandi', 'emir_kapandi',
  'talep_reddedildi', 'talep_geri_cekildi', 'kayitsiz_yururluk'
));
