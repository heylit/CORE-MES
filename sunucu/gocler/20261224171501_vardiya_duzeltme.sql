-- 4931: geçmiş günün vardiya düzeni yanlış girilmişse yetkili kişi gerekçeyle düzeltir. Düzeltme vardiya_duzen_gecmisi'nin üstüne konur;
-- kayıt değişmez ve silinmez, geri alma ayrı satırdır.
CREATE TABLE vardiya_duzeltme_islemi (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ilk_gun date NOT NULL,
  son_gun date NOT NULL,
  -- Aynı komut bugünkü düzeni de yazdı; geri alma bugünü değiştirmez, ekran bunu söyler.
  bundan_sonra boolean NOT NULL,
  -- Bugüne de yazılan hedeflerin yazmadan önceki değeri. Hedef saklanan düzende hiç yoksa geçmişi ilk tanımıyla okunur; bu değer olmasa
  -- bugüne yazılan, seçilen günlerin öncesine de taşardı ve geri alınca dönmezdi.
  onceki_duzen jsonb CONSTRAINT vardiya_duzeltme_islemi_onceki_nesne CHECK (jsonb_typeof(onceki_duzen) = 'object'),
  gerekce text NOT NULL CONSTRAINT vardiya_duzeltme_islemi_gerekce_dolu CHECK (btrim(gerekce) <> '' AND char_length(gerekce) <= 300),
  yazan_id int NOT NULL CONSTRAINT vardiya_duzeltme_islemi_yazan_fk REFERENCES kisi,
  yazildi timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT vardiya_duzeltme_islemi_aralik CHECK (ilk_gun <= son_gun),
  CONSTRAINT vardiya_duzeltme_islemi_onceki_tam CHECK ((onceki_duzen IS NOT NULL) = bundan_sonra)
);

-- Hedef yabancı anahtar değildir: silinen iş merkezi, kişi ya da vardiya geçmiş kaydı düşürmez.
CREATE TABLE vardiya_duzeltme_satiri (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  islem_id int NOT NULL CONSTRAINT vardiya_duzeltme_satiri_islem_fk REFERENCES vardiya_duzeltme_islemi,
  tur text NOT NULL CONSTRAINT vardiya_duzeltme_satiri_tur_degeri CHECK (tur IN ('vardiya', 'matris', 'kisi', 'vardiya-gunu', 'departman', 'varsayilan')),
  hedef_id int CONSTRAINT vardiya_duzeltme_satiri_hedef CHECK ((hedef_id IS NULL) = (tur = 'varsayilan')),
  gun smallint CONSTRAINT vardiya_duzeltme_satiri_gun_araligi CHECK (gun BETWEEN 1 AND 7),
  deger jsonb NOT NULL,
  CONSTRAINT vardiya_duzeltme_satiri_gun_turu CHECK ((gun IS NOT NULL) = (tur IN ('matris', 'vardiya-gunu'))),
  CONSTRAINT vardiya_duzeltme_satiri_tekil UNIQUE NULLS NOT DISTINCT (islem_id, tur, hedef_id, gun)
);

CREATE TABLE vardiya_duzeltme_iptali (
  islem_id int CONSTRAINT vardiya_duzeltme_iptali_tekil PRIMARY KEY CONSTRAINT vardiya_duzeltme_iptali_islem_fk REFERENCES vardiya_duzeltme_islemi,
  gerekce text NOT NULL CONSTRAINT vardiya_duzeltme_iptali_gerekce_dolu CHECK (btrim(gerekce) <> '' AND char_length(gerekce) <= 300),
  yazan_id int NOT NULL CONSTRAINT vardiya_duzeltme_iptali_yazan_fk REFERENCES kisi,
  yazildi timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER vardiya_duzeltme_islemi_yalniz_ekleme BEFORE UPDATE OR DELETE ON vardiya_duzeltme_islemi FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER vardiya_duzeltme_islemi_bosaltma BEFORE TRUNCATE ON vardiya_duzeltme_islemi FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER vardiya_duzeltme_satiri_yalniz_ekleme BEFORE UPDATE OR DELETE ON vardiya_duzeltme_satiri FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER vardiya_duzeltme_satiri_bosaltma BEFORE TRUNCATE ON vardiya_duzeltme_satiri FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER vardiya_duzeltme_iptali_yalniz_ekleme BEFORE UPDATE OR DELETE ON vardiya_duzeltme_iptali FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER vardiya_duzeltme_iptali_bosaltma BEFORE TRUNCATE ON vardiya_duzeltme_iptali FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
