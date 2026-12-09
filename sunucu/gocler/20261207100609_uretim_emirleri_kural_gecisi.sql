-- Üretim Terminali kipli engelleri (4213-2, karar 4213 madde 1 ve 5): operatör bir sunucu engelini "Sorarak geç" kipinde gerekçeyle ya da
-- "Direkt geç" kipinde sorulmadan aştı. Kim, hangi emirde ve adımda, hangi eylemde, hangi kuralı, hangi kipte ve gerekçeyle aştı; aşılan
-- engelin o anki metni ve makineleri. Adım null: adımsız emir. Gerekçe yalnız Sorarak geç'te vardır.
-- Yalnız eklenen defterdir; Adım Durumu geçmişi ve Üretim akışı okur.
CREATE TABLE emir_adimi_kural_gecisi (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  uretim_emri_id int NOT NULL REFERENCES uretim_emri,
  is_emri_id int REFERENCES uretim_emirleri_is_emri,
  kisi_id int NOT NULL REFERENCES kisi,
  kural text NOT NULL CONSTRAINT emir_adimi_kural_gecisi_kural_degeri CHECK (kural IN ('makine-ayrimi', 'atama-disi', 'cnc-kurulumu')),
  kip text NOT NULL CONSTRAINT emir_adimi_kural_gecisi_kip_degeri CHECK (kip IN ('sor', 'gec')),
  eylem text NOT NULL CONSTRAINT emir_adimi_kural_gecisi_eylem_degeri CHECK (eylem IN ('baslat', 'devam', 'devral')),
  gerekce text CONSTRAINT emir_adimi_kural_gecisi_gerekce_boyu CHECK (char_length(btrim(gerekce)) BETWEEN 10 AND 500),
  ayrinti text NOT NULL CONSTRAINT emir_adimi_kural_gecisi_ayrinti_dolu CHECK (char_length(btrim(ayrinti)) BETWEEN 1 AND 1000),
  makine_idleri int[] NOT NULL DEFAULT '{}' CONSTRAINT emir_adimi_kural_gecisi_makine_sayisi CHECK (cardinality(makine_idleri) <= 50),
  zaman timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT emir_adimi_kural_gecisi_gerekce_kipi CHECK ((kip = 'sor') = (gerekce IS NOT NULL))
);
CREATE INDEX emir_adimi_kural_gecisi_emir_idx ON emir_adimi_kural_gecisi (uretim_emri_id, id);
CREATE INDEX emir_adimi_kural_gecisi_is_emri_idx ON emir_adimi_kural_gecisi (is_emri_id, id);
CREATE INDEX emir_adimi_kural_gecisi_kisi_fk_idx ON emir_adimi_kural_gecisi (kisi_id);
CREATE TRIGGER emir_adimi_kural_gecisi_degismez BEFORE UPDATE OR DELETE ON emir_adimi_kural_gecisi
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER emir_adimi_kural_gecisi_bosaltilmaz BEFORE TRUNCATE ON emir_adimi_kural_gecisi
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
