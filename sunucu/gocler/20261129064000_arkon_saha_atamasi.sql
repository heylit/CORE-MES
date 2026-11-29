-- Üretim Hazırlık'ın saha ataması (kart 3784, karar B): iş, planı ezerek başka makineye ya da başka kişiye verilir; plan değişmez.
-- Bölünmüş işte atama parça başınadır (parca_no, plandaki parçanın numarası); bölünmemiş işte 0.
-- Tablo yalnız eklenir: işin bugünkü ataması son olayından çıkar ("ver" hedefi taşır, "plana-don" atamayı kaldırır), her değişiklik iz bırakır.
CREATE TABLE arkon_saha_atamasi (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  -- Yabancı anahtar BİLİNÇLİ YOK: iş emri satırına anahtar, yazma işlemine KEY SHARE kilidi verir; TMI komutlarının FOR UPDATE'iyle çakışır
  -- (arkon_kuyruk_sirasi ile aynı gerekçe). İş emrinin varlığı ve açıklığı serviste uretim-emirleri disari.ts ile denetlenir.
  is_emri_id int NOT NULL CONSTRAINT arkon_saha_atamasi_is_emri_pozitif CHECK (is_emri_id > 0),
  parca_no int NOT NULL DEFAULT 0 CONSTRAINT arkon_saha_atamasi_parca_no_negatif_degil CHECK (parca_no >= 0),
  olay text NOT NULL CONSTRAINT arkon_saha_atamasi_olay_degeri CHECK (olay IN ('ver', 'plana-don')),
  kaynak_tur text CONSTRAINT arkon_saha_atamasi_kaynak_degeri CHECK (kaynak_tur IN ('makine', 'kisi')),
  kaynak_id int,
  neden text CONSTRAINT arkon_saha_atamasi_neden_degeri CHECK (neden IN ('ariza', 'operator-yok', 'aparat', 'oncelik', 'diger')),
  aciklama text CONSTRAINT arkon_saha_atamasi_aciklama_bicimi CHECK (aciklama IS NULL OR (btrim(aciklama) <> '' AND length(aciklama) <= 200)),
  kisi_id int NOT NULL REFERENCES kisi (id),
  zaman timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT arkon_saha_atamasi_ver_butun CHECK (
    (olay = 'ver' AND kaynak_tur IS NOT NULL AND kaynak_id IS NOT NULL AND neden IS NOT NULL AND (neden <> 'diger' OR aciklama IS NOT NULL))
    OR (olay = 'plana-don' AND kaynak_tur IS NULL AND kaynak_id IS NULL AND neden IS NULL)
  )
);
CREATE INDEX arkon_saha_atamasi_is_emri_idx ON arkon_saha_atamasi (is_emri_id, parca_no, id);
CREATE TRIGGER arkon_saha_atamasi_degismez BEFORE UPDATE OR DELETE ON arkon_saha_atamasi
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER arkon_saha_atamasi_bosaltilmaz BEFORE TRUNCATE ON arkon_saha_atamasi
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();

-- Atama yetkisi kuyruk sırasınınkiyle aynı rollere açılır (CAM, planlama, planlama müdürü); Arkon rolü değildir. Yönetici rolü bütün işlemleri taşır.
-- Bilinmeyen rol kodu boş kimlik üretir ve NOT NULL'a takılır; Yetkiler ekranından önceden verilmiş satır atlanır.
INSERT INTO rol_islemi (rol_id, islem)
SELECT (SELECT id FROM rol WHERE kod = m.kod), m.islem
  FROM (VALUES
    ('cam', 'arkon.kuyruk-ata'),
    ('planlama_proje', 'arkon.kuyruk-ata'),
    ('planlama_muduru', 'arkon.kuyruk-ata')
  ) AS m (kod, islem)
ON CONFLICT (rol_id, islem) DO NOTHING;
