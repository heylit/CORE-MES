-- 4935 (SVK-6 a): sevkiyat kontrol listesi. Yalnız yeni tablolar; program boş listeyle gelir ve geçmiş teslimlere satır yazılmaz.
-- Maddenin metni değişmez: düzenlenen madde kaldırılır, yenisi eklenir. Böylece ekranda görülen madde kimliğiyle denetlenir.
CREATE TABLE sevkiyat_kontrol_maddesi (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  metin text NOT NULL CONSTRAINT sevkiyat_kontrol_maddesi_metin CHECK (metin = btrim(metin) AND length(metin) BETWEEN 1 AND 120),
  sira int NOT NULL CONSTRAINT sevkiyat_kontrol_maddesi_sira CHECK (sira > 0),
  ekleyen_kisi_id int NOT NULL CONSTRAINT sevkiyat_kontrol_maddesi_ekleyen REFERENCES kisi (id),
  eklendi timestamptz NOT NULL DEFAULT now(),
  kaldiran_kisi_id int CONSTRAINT sevkiyat_kontrol_maddesi_kaldiran REFERENCES kisi (id),
  kaldirildi timestamptz,
  CONSTRAINT sevkiyat_kontrol_maddesi_kaldirma CHECK ((kaldirildi IS NULL) = (kaldiran_kisi_id IS NULL))
);
CREATE UNIQUE INDEX sevkiyat_kontrol_maddesi_tek ON sevkiyat_kontrol_maddesi (metin) WHERE kaldirildi IS NULL;

-- Doldurulan liste, maddelerin o günkü metniyle. Düzeltme yeni kayıttır; geçerli olan, durağın ya da kalemin son kaydıdır.
-- anahtar: sefer günü ve durak (kapıdan alımda firma ve gün); aynı durağın haberi bununla tek kalır.
CREATE TABLE sevkiyat_kontrol_kaydi (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  anahtar text NOT NULL CONSTRAINT sevkiyat_kontrol_kaydi_anahtar CHECK (length(anahtar) BETWEEN 1 AND 100),
  sefer_gunu date NOT NULL,
  maddeler jsonb NOT NULL CONSTRAINT sevkiyat_kontrol_kaydi_maddeler CHECK (jsonb_typeof(maddeler) = 'array' AND jsonb_array_length(maddeler) BETWEEN 1 AND 30),
  eksik int NOT NULL CONSTRAINT sevkiyat_kontrol_kaydi_eksik CHECK (eksik BETWEEN 0 AND 30),
  not_metni text CONSTRAINT sevkiyat_kontrol_kaydi_not CHECK (length(not_metni) BETWEEN 1 AND 500),
  kisi_id int NOT NULL CONSTRAINT sevkiyat_kontrol_kaydi_kisi REFERENCES kisi (id),
  -- Teslimden sonra doldurulan liste yüklemede bakılmış sayılmaz; ekran bunu söyler.
  teslimden_sonra boolean NOT NULL,
  -- Kapıdan alımda liste çıkışla aynı işlemde yazılır; çıkışın zamanından geride kalmasın diye satırın yazıldığı an.
  zaman timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX sevkiyat_kontrol_kaydi_anahtar_dizini ON sevkiyat_kontrol_kaydi (anahtar);
CREATE TRIGGER sevkiyat_kontrol_kaydi_yalniz_ekleme BEFORE UPDATE OR DELETE ON sevkiyat_kontrol_kaydi
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER sevkiyat_kontrol_kaydi_bosaltilmaz BEFORE TRUNCATE ON sevkiyat_kontrol_kaydi
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();

-- Kaydın kapsadığı işler ya da firmanın kendi aldığı (işi olmayan) kalemler.
CREATE TABLE sevkiyat_kontrol_bagi (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kayit_id bigint NOT NULL CONSTRAINT sevkiyat_kontrol_bagi_kayit REFERENCES sevkiyat_kontrol_kaydi (id),
  is_id int CONSTRAINT sevkiyat_kontrol_bagi_is REFERENCES sevkiyat_isi (id),
  kalem_id int CONSTRAINT sevkiyat_kontrol_bagi_kalem REFERENCES sevkiyat_bekleyen (id),
  CONSTRAINT sevkiyat_kontrol_bagi_biri CHECK (num_nonnulls(is_id, kalem_id) = 1),
  CONSTRAINT sevkiyat_kontrol_bagi_is_tek UNIQUE (kayit_id, is_id),
  CONSTRAINT sevkiyat_kontrol_bagi_kalem_tek UNIQUE (kayit_id, kalem_id)
);
CREATE INDEX sevkiyat_kontrol_bagi_is_dizini ON sevkiyat_kontrol_bagi (is_id) WHERE is_id IS NOT NULL;
CREATE INDEX sevkiyat_kontrol_bagi_kalem_dizini ON sevkiyat_kontrol_bagi (kalem_id) WHERE kalem_id IS NOT NULL;
CREATE TRIGGER sevkiyat_kontrol_bagi_yalniz_ekleme BEFORE UPDATE OR DELETE ON sevkiyat_kontrol_bagi
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER sevkiyat_kontrol_bagi_bosaltilmaz BEFORE TRUNCATE ON sevkiyat_kontrol_bagi
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();

-- Listesi doldurulmadan teslim edilenler, teslim anında yazılır: sonradan hesaplansaydı ilk madde eklenince geçmişin bütün teslimleri
-- eksik görünür, maddeler kaldırılınca gerçek eksikler kaybolurdu. Teslim geri alınınca satır silinir.
CREATE TABLE sevkiyat_kontrol_listesiz (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  anahtar text NOT NULL CONSTRAINT sevkiyat_kontrol_listesiz_anahtar CHECK (length(anahtar) BETWEEN 1 AND 100),
  is_id int CONSTRAINT sevkiyat_kontrol_listesiz_is REFERENCES sevkiyat_isi (id),
  kalem_id int CONSTRAINT sevkiyat_kontrol_listesiz_kalem REFERENCES sevkiyat_bekleyen (id),
  zaman timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT sevkiyat_kontrol_listesiz_biri CHECK (num_nonnulls(is_id, kalem_id) = 1),
  CONSTRAINT sevkiyat_kontrol_listesiz_is_tek UNIQUE (is_id),
  CONSTRAINT sevkiyat_kontrol_listesiz_kalem_tek UNIQUE (kalem_id)
);
CREATE INDEX sevkiyat_kontrol_listesiz_anahtar_dizini ON sevkiyat_kontrol_listesiz (anahtar);

-- Durak başına tek haber. Bildirimin kendi tekilliği okununca biter; burada haber, durağın eksiği kapanana kadar açık kalır.
CREATE TABLE sevkiyat_kontrol_haberi (
  anahtar text PRIMARY KEY CONSTRAINT sevkiyat_kontrol_haberi_anahtar CHECK (length(anahtar) BETWEEN 1 AND 100),
  acildi timestamptz NOT NULL DEFAULT now(),
  kapandi timestamptz
);
