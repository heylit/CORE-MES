-- 4341: ilk ödeme listesi, bugün formda sabit olan 4 çeşit ve 4 yöntem; adlar bugünkü metinle aynıdır ki kayıtlı metinler
-- ("Terminden itibaren 30 gün vadeli, çek ile") seçiciye geri çözülsün. Yalnız tablo boşsa yazar: göç ikinci kez koşsa ya da
-- liste ekrandan doldurulmuşsa hiçbir satır eklenmez, var olan satıra dokunulmaz.
INSERT INTO siparisler_odeme_secenegi (tur, ad, vadeli, sira)
SELECT v.tur, v.ad, v.vadeli, v.sira
FROM (VALUES
  ('cesit', 'Şimdi peşin', false, 1),
  ('cesit', 'Terminde peşin', false, 2),
  ('cesit', 'Terminden itibaren', true, 3),
  ('cesit', 'Şimdiden itibaren', true, 4),
  ('yontem', 'Açık hesap', false, 1),
  ('yontem', 'Çek', false, 2),
  ('yontem', 'Nakit', false, 3),
  ('yontem', 'Havale / EFT', false, 4)
) AS v (tur, ad, vadeli, sira)
WHERE NOT EXISTS (SELECT 1 FROM siparisler_odeme_secenegi);
