-- 3996 a: satış siparişi kalemi tanımlı sipariş biriminde girilebilir (örnek "Set (10)" = 10 adet). Kalemin miktarı ve birim fiyatı
-- kartın biriminde (temel) kalır; stok, emir, sevk ve Logo onu okur. Birim, girilen miktar ve kayıt anındaki katsayı kalemde ayrıca
-- tutulur: tanım sonradan değişse de eski kalem kendi katsayısını taşır. Yalnız ekleme; eski kalemler boş kalır (= temel birim).
CREATE TABLE siparisler_siparis_birimi (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ad text NOT NULL CONSTRAINT siparisler_siparis_birimi_ad CHECK (btrim(ad) = ad AND length(ad) BETWEEN 1 AND 40),
  -- 1 sipariş birimi = katsayi kadar temel birim.
  katsayi numeric(14, 6) NOT NULL CONSTRAINT siparisler_siparis_birimi_katsayi CHECK (katsayi > 0),
  temel_birim text NOT NULL CONSTRAINT siparisler_siparis_birimi_temel REFERENCES malzeme_birimi (kod),
  aktif boolean NOT NULL DEFAULT true,
  olusturan_id int NOT NULL CONSTRAINT siparisler_siparis_birimi_olusturan REFERENCES kisi (id),
  olusturma timestamptz NOT NULL DEFAULT now(),
  guncelleyen_id int CONSTRAINT siparisler_siparis_birimi_guncelleyen REFERENCES kisi (id),
  guncelleme timestamptz,
  surum int NOT NULL DEFAULT 1 CONSTRAINT siparisler_siparis_birimi_surum CHECK (surum >= 1)
);
-- Ad büyük-küçük harf farkıyla iki kez açılmaz.
CREATE UNIQUE INDEX siparisler_siparis_birimi_ad_tek ON siparisler_siparis_birimi (lower(ad));

CREATE TRIGGER siparisler_siparis_birimi_degisiklik AFTER INSERT OR UPDATE OR DELETE ON siparisler_siparis_birimi
  FOR EACH ROW EXECUTE FUNCTION denetim_degisiklik_yaz('id', 'surum', 'olusturan_id', 'olusturma', 'guncelleyen_id', 'guncelleme');

ALTER TABLE siparisler_siparis_satiri
  ADD COLUMN siparis_birimi_id int CONSTRAINT siparisler_siparis_satiri_siparis_birimi REFERENCES siparisler_siparis_birimi (id),
  ADD COLUMN birim_miktari numeric(14, 3) CONSTRAINT siparisler_siparis_satiri_birim_miktari CHECK (birim_miktari > 0),
  ADD COLUMN birim_katsayisi numeric(14, 6) CONSTRAINT siparisler_siparis_satiri_birim_katsayisi CHECK (birim_katsayisi > 0),
  -- Sipariş biriminde girilen birim fiyat; fiyatsız kalemde (201 a) birim_fiyat gibi boştur.
  ADD COLUMN birim_fiyati numeric(17, 4) CONSTRAINT siparisler_siparis_satiri_birim_fiyati CHECK (birim_fiyati >= 0),
  ADD CONSTRAINT siparisler_siparis_satiri_birim_butun CHECK (
    (siparis_birimi_id IS NULL AND birim_miktari IS NULL AND birim_katsayisi IS NULL AND birim_fiyati IS NULL)
    OR (siparis_birimi_id IS NOT NULL AND birim_miktari IS NOT NULL AND birim_katsayisi IS NOT NULL
        AND (birim_fiyati IS NULL) = (birim_fiyat IS NULL)));
