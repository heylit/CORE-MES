-- Rota şablonu adımın istasyonunu, süresini ve bağımlılığını da saklar (5089). Boş alan bugünkü gibi operasyon kataloğundan gelir; var olan
-- şablonlarda hepsi boştur ve davranışları değişmez. Kısıtlar firmaya değil fason işaretine bağlıdır: firma silinince fason adımı kalır.
ALTER TABLE rota_sablon_adimi
  ADD COLUMN istasyon_id int CONSTRAINT rota_sablon_adimi_istasyon_bagi REFERENCES istasyon (id),
  ADD COLUMN makine_id int CONSTRAINT rota_sablon_adimi_makine_bagi REFERENCES makine (id),
  ADD COLUMN fason boolean NOT NULL DEFAULT false,
  ADD COLUMN fason_firma_id int CONSTRAINT rota_sablon_adimi_fason_firma_bagi REFERENCES musteri_tedarikci_firma (id),
  ADD COLUMN termin_gun int CONSTRAINT rota_sablon_adimi_termin_gun CHECK (termin_gun BETWEEN 1 AND 365),
  ADD COLUMN hazirlik_dk numeric(8, 2) CONSTRAINT rota_sablon_adimi_hazirlik CHECK (hazirlik_dk >= 0),
  ADD COLUMN ayar_dk numeric(8, 2) CONSTRAINT rota_sablon_adimi_ayar_dk CHECK (ayar_dk >= 0),
  ADD COLUMN islem_suresi_dk numeric(10, 4) CONSTRAINT rota_sablon_adimi_islem_suresi CHECK (islem_suresi_dk > 0),
  ADD COLUMN degisim_suresi_dk numeric(10, 4) CONSTRAINT rota_sablon_adimi_degisim_suresi CHECK (degisim_suresi_dk >= 0),
  ADD COLUMN bekleme_dk numeric(10, 4) CONSTRAINT rota_sablon_adimi_bekleme CHECK (bekleme_dk > 0 AND bekleme_dk <= 99999),
  ADD COLUMN bagimlilik text CONSTRAINT rota_sablon_adimi_bagimlilik CHECK (bagimlilik IN ('bagimsiz', 'bekleyen', 'akisli')),
  ADD COLUMN devir_adedi int CONSTRAINT rota_sablon_adimi_devir_pozitif CHECK (devir_adedi > 0),
  ADD COLUMN fire_payi_yuzde numeric(5, 2) CONSTRAINT rota_sablon_adimi_fire_payi CHECK (fire_payi_yuzde >= 0 AND fire_payi_yuzde <= 95),
  ADD COLUMN cevrimde_parca int CONSTRAINT rota_sablon_adimi_cevrimde_parca CHECK (cevrimde_parca BETWEEN 1 AND 1000),
  ADD CONSTRAINT rota_sablon_adimi_tek_kaynak CHECK (num_nonnulls(istasyon_id, makine_id) <= 1),
  ADD CONSTRAINT rota_sablon_adimi_fasonda CHECK (fason OR (fason_firma_id IS NULL AND termin_gun IS NULL)),
  ADD CONSTRAINT rota_sablon_adimi_fason_suresiz CHECK (
    NOT fason OR num_nonnulls(istasyon_id, makine_id, hazirlik_dk, ayar_dk, islem_suresi_dk, degisim_suresi_dk, cevrimde_parca) = 0),
  ADD CONSTRAINT rota_sablon_adimi_degisim_islemle CHECK (degisim_suresi_dk IS NULL OR islem_suresi_dk IS NOT NULL),
  -- Bağımlılık boşken de denetlenir: boş değer karşılaştırmayı geçirmez.
  ADD CONSTRAINT rota_sablon_adimi_devir_tutarli CHECK ((bagimlilik IS NOT DISTINCT FROM 'akisli') = (devir_adedi IS NOT NULL));
