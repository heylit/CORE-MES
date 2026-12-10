-- 4341: satış teklifi ve siparişinde seçilen ödeme çeşitleri (peşin, vadeli ...) ve ödeme yöntemleri (çek, havale ...).
-- Sistem Ayarları > Siparişler'de tanımlanır. Kayıtlarda seçim metin olarak kalır (3400 a); seçenek değişse de eski metin değişmez.
-- Yeni, boş tablo; var olan tabloya dokunmaz.
CREATE TABLE siparisler_odeme_secenegi (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tur text NOT NULL CONSTRAINT siparisler_odeme_secenegi_tur CHECK (tur IN ('cesit', 'yontem')),
  ad text NOT NULL CONSTRAINT siparisler_odeme_secenegi_ad CHECK (btrim(ad) = ad AND length(ad) BETWEEN 1 AND 60),
  -- Vadeli çeşitte formda süre (gün/ay) sorulur; yöntem vadeli olmaz.
  vadeli boolean NOT NULL DEFAULT false,
  aktif boolean NOT NULL DEFAULT true,
  sira int NOT NULL CONSTRAINT siparisler_odeme_secenegi_sira CHECK (sira >= 0),
  -- İlk liste göçle gelir ve kişisizdir; ekrandan açılan satırda kişi sunucudan yazılır.
  olusturan_id int CONSTRAINT siparisler_odeme_secenegi_olusturan REFERENCES kisi (id),
  olusturma timestamptz NOT NULL DEFAULT now(),
  guncelleyen_id int CONSTRAINT siparisler_odeme_secenegi_guncelleyen REFERENCES kisi (id),
  guncelleme timestamptz,
  surum int NOT NULL DEFAULT 1 CONSTRAINT siparisler_odeme_secenegi_surum CHECK (surum >= 1),
  CONSTRAINT siparisler_odeme_secenegi_vadeli_cesit CHECK (tur = 'cesit' OR NOT vadeli)
);
-- Aynı türde aynı ad büyük-küçük harf farkıyla iki kez açılmaz (Risk r4: eşzamanlı eklemeyi kısıt yakalar). lower() Türkçe yerel
-- ayarda I'yı ı'ya çevirir; Türkçe büyük harfler önce translate ile küçültülür ki sonuç harmanlamaya bağlı olmasın (4045'teki gibi).
CREATE UNIQUE INDEX siparisler_odeme_secenegi_ad_tek ON siparisler_odeme_secenegi (tur, lower(translate(ad, 'IİıŞĞÜÖÇ', 'iiişğüöç')));

CREATE TRIGGER siparisler_odeme_secenegi_degisiklik AFTER INSERT OR UPDATE OR DELETE ON siparisler_odeme_secenegi
  FOR EACH ROW EXECUTE FUNCTION denetim_degisiklik_yaz('id', 'surum', 'olusturan_id', 'olusturma', 'guncelleyen_id', 'guncelleme');
