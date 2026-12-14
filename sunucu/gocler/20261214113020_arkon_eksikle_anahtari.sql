-- 4471 (kullanıcı 14.12, kart madde 8): "Gönderilemez işi gerekçeyle gönderme" anahtarı kalkar; gönderimde eksik bilgi Üretim kuralları
-- satırlarından (uretim-emirleri.gonderme-*, kurulum Uyarır) okunur. Eski değer okunmaz; politika belgesinin öteki alanları değişmez,
-- başlatma ve elle giriş ayarlarına dokunulmaz. Eski değer göç çıktısına yazılır; anahtar yoksa hiçbir şey yapılmaz (yeniden koşulabilir).
DO $$
DECLARE eski jsonb;
BEGIN
  SELECT govde #> '{v,eksikle}' INTO eski FROM arkon_belge WHERE depo = 'kv' AND kimlik = 'policy';
  IF eski IS NULL THEN
    RAISE NOTICE '4471: politika belgesinde eksikle anahtari yok, degisiklik yok';
    RETURN;
  END IF;
  RAISE NOTICE '4471: eksikle anahtari kaldiriliyor, eski deger %', eski;
  -- Sürüm artar: açık ekranlar politikayı yeniden okur, eski kopyayla yazım çakışma olarak döner.
  UPDATE arkon_belge
     SET govde = govde #- '{v,eksikle}', surum = greatest(surum + 1, (extract(epoch FROM clock_timestamp()) * 1000)::bigint)
   WHERE depo = 'kv' AND kimlik = 'policy';
END $$;
