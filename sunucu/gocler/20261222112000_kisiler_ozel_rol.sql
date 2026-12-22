-- Yerleşik olmayan rol ekrandan açılır (4692). Rol hangi rolden kopyalandığını ve hangi yerleşik rolün menüsünü kullandığını taşır:
-- menü ve ana sayfa rol koduna bakar, kopyanın kodu ise yenidir. Yalnız ekler; var olan satırların değeri değişmez.
ALTER TABLE rol
  ADD COLUMN baslangic_rol_id int CONSTRAINT rol_baslangic_rol_fk REFERENCES rol ON DELETE SET NULL,
  ADD COLUMN gorunum_kodu text CONSTRAINT rol_gorunum_kodu_bicimi CHECK (gorunum_kodu ~ '^[a-z][a-z0-9_]*$'),
  -- Adı ve açılış sayfasını korur; işlem satırı hedef durumu söyleyen komutla değişir, sürümü artırmaz.
  ADD COLUMN surum int NOT NULL DEFAULT 1;

-- Kısmi: ileride göçle gelen yerleşik rol, ekrandan açılmış aynı adlı role takılıp güncellemeyi durdurmasın.
CREATE UNIQUE INDEX rol_ozel_ad_tek ON rol (public.arama_sade(btrim(ad))) WHERE NOT yerlesik;

-- Rol silinince sorumluluk matrisindeki harfleri sessizce gitmesin: kullanılan rol silinmez.
ALTER TABLE raci_hucresi
  DROP CONSTRAINT raci_hucresi_rol_id_fkey,
  ADD CONSTRAINT raci_hucresi_rol_id_fkey FOREIGN KEY (rol_id) REFERENCES rol;
