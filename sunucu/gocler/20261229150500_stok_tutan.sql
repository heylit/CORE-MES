-- 5563 (5473 dilim 3): reddedilen, karar bekleyen ya da şartlı parçayı hangi kaydın tuttuğu yazılır; bugün her kapanışta hareketlerden ve bakiyeden
-- yeniden hesaplanıyor. Bu göç yalnız ekler: var olan satır değişmez, hiçbir ekran, kural ve sınır bu tabloları okumaz (3b-1, gölge).

-- Sıcak yolun söylediği tek şey: bu hareket şu kaydın tutması ya da bırakmasıdır; kapanışın hükmü harekete bağlı olmayabilir (hurda kararında parça yerinde kalır).
CREATE TABLE stok_tutan_olayi (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  olay text NOT NULL CONSTRAINT stok_tutan_olayi_olay CHECK (olay IN ('tut', 'birak', 'kapanis')),
  tur text NOT NULL CONSTRAINT stok_tutan_olayi_tur CHECK (tur IN ('hatali', 'ilk_parca', 'uygunsuzluk', 'mal_kabul', 'sartli_fason', 'muhendislik')),
  -- Tutan kaydın sahibi modüldeki kimliği; yabancı anahtar yok: kayıt başka modülün tablosundadır.
  kayit text NOT NULL CONSTRAINT stok_tutan_olayi_kayit_dolu CHECK (btrim(kayit) <> ''),
  hareket_id bigint REFERENCES stok_hareketi (id),
  hukum text CONSTRAINT stok_tutan_olayi_hukum CHECK (hukum IN ('birakan', 'birakmayan', 'yeniden_isle')),
  kisi_id int REFERENCES kisi (id),
  zaman timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT stok_tutan_olayi_hareket_butun CHECK ((olay = 'kapanis') OR hareket_id IS NOT NULL),
  CONSTRAINT stok_tutan_olayi_hukum_butun CHECK ((olay = 'kapanis') = (hukum IS NOT NULL))
);
CREATE UNIQUE INDEX stok_tutan_olayi_tek ON stok_tutan_olayi (hareket_id, tur, kayit, olay) WHERE hareket_id IS NOT NULL;
CREATE INDEX stok_tutan_olayi_kayit_idx ON stok_tutan_olayi (tur, kayit, id);
CREATE TRIGGER stok_tutan_olayi_degismez BEFORE UPDATE OR DELETE ON stok_tutan_olayi FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER stok_tutan_olayi_bosaltilmaz BEFORE TRUNCATE ON stok_tutan_olayi FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();

-- Parça başka malzemeye ya da ürüne dönüşünce defter çıkışı girişe bağlamaz; bağı sayım, tüketim, eksi kapama ve sayım farkı söyler.
CREATE TABLE stok_tutan_donusum (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  cikis_hareket_id bigint NOT NULL REFERENCES stok_hareketi (id),
  giris_hareket_id bigint NOT NULL REFERENCES stok_hareketi (id),
  miktar numeric(14,3) NOT NULL CONSTRAINT stok_tutan_donusum_miktar_pozitif CHECK (miktar > 0),
  zaman timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT stok_tutan_donusum_iki_hareket CHECK (cikis_hareket_id <> giris_hareket_id),
  CONSTRAINT stok_tutan_donusum_tek UNIQUE (cikis_hareket_id, giris_hareket_id)
);
CREATE INDEX stok_tutan_donusum_giris_idx ON stok_tutan_donusum (giris_hareket_id);
CREATE TRIGGER stok_tutan_donusum_degismez BEFORE UPDATE OR DELETE ON stok_tutan_donusum FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER stok_tutan_donusum_bosaltilmaz BEFORE TRUNCATE ON stok_tutan_donusum FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();

-- Tutulan miktarın dilimi; anahtarı bakiyenin anahtarıdır. Bakiye satırına bağlanmaz: satır sıfıra inince silinir. Aynı yerde birden çok dilim durur
-- (yalnız a, a ve b, yalnız b). bilinmiyor: dilim deftere yetişemedi ya da hesap tutmadı; okuyan bu dilime güvenmez.
CREATE TABLE stok_tutan_dilim (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  -- Karta bağ kurulmaz: dilim hareket defterinden türer, kartı zaten hareket tutar; ikinci bağ kartın kullanım yerlerine yeni bir ad eklerdi.
  malzeme_id integer NOT NULL,
  konum_id int NOT NULL REFERENCES stok_konum,
  parti_id bigint REFERENCES stok_parti (id),
  statu_id int REFERENCES recete_rota_statu (id),
  kalite_durumu text NOT NULL CONSTRAINT stok_tutan_dilim_kalite CHECK (kalite_durumu IN ('serbest', 'karar_bekliyor', 'sartli', 'red')),
  miktar numeric(14,3) NOT NULL CONSTRAINT stok_tutan_dilim_miktar_pozitif CHECK (miktar > 0),
  is_emri_id int,
  bilinmiyor boolean NOT NULL DEFAULT false,
  olusma timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX stok_tutan_dilim_yer_idx ON stok_tutan_dilim (malzeme_id, konum_id, parti_id, statu_id, kalite_durumu);

-- Dilimi tutan kayıtlar. Kapanan tutan silinmez: hükmü, parçanın sonradan açılıp açılmayacağını söyler.
CREATE TABLE stok_tutan_dilim_tutani (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  dilim_id bigint NOT NULL REFERENCES stok_tutan_dilim (id) ON DELETE CASCADE,
  tur text NOT NULL CONSTRAINT stok_tutan_dilim_tutani_tur CHECK (tur IN ('hatali', 'ilk_parca', 'uygunsuzluk', 'mal_kabul', 'sartli_fason', 'muhendislik')),
  kayit text NOT NULL CONSTRAINT stok_tutan_dilim_tutani_kayit_dolu CHECK (btrim(kayit) <> ''),
  acilis timestamptz NOT NULL DEFAULT clock_timestamp(),
  kapanis timestamptz,
  hukum text CONSTRAINT stok_tutan_dilim_tutani_hukum CHECK (hukum IN ('birakan', 'birakmayan', 'yeniden_isle')),
  -- "Yeniden işle" hükmünü lotun sonraki kaydının bırakması kaldırır.
  kaldirildi boolean NOT NULL DEFAULT false,
  CONSTRAINT stok_tutan_dilim_tutani_kapanis_butun CHECK ((kapanis IS NULL) = (hukum IS NULL)),
  CONSTRAINT stok_tutan_dilim_tutani_tek UNIQUE (dilim_id, tur, kayit)
);
CREATE INDEX stok_tutan_dilim_tutani_kayit_idx ON stok_tutan_dilim_tutani (tur, kayit);

-- Dilime işlenmiş hareketler tek tek yazılır: "son işlenen kimlik" geç biten işlemin hareketini kaçırır. Malzemenin kaydı ilk tutmayla başlar;
-- ondan önceki hareket işlenmez.
CREATE TABLE stok_tutan_islenen (
  hareket_id bigint PRIMARY KEY REFERENCES stok_hareketi (id),
  malzeme_id integer NOT NULL,
  zaman timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE stok_tutan_baslangic (
  malzeme_id integer PRIMARY KEY,
  ilk_hareket_id bigint NOT NULL,
  zaman timestamptz NOT NULL DEFAULT clock_timestamp()
);

-- Dönüşen çıkışın götürdüğü tutma, giriş hareketi işlenene dek burada bekler (çıkış ve giriş ayrı malzemelerdir, ayrı işlenir).
CREATE TABLE stok_tutan_tasinan (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  cikis_hareket_id bigint NOT NULL REFERENCES stok_hareketi (id),
  giris_hareket_id bigint NOT NULL REFERENCES stok_hareketi (id),
  miktar numeric(14,3) NOT NULL CONSTRAINT stok_tutan_tasinan_miktar_pozitif CHECK (miktar > 0),
  cikis_miktari numeric(14,3) NOT NULL CONSTRAINT stok_tutan_tasinan_cikis_pozitif CHECK (cikis_miktari > 0),
  bilinmiyor boolean NOT NULL DEFAULT false,
  tutanlar jsonb NOT NULL,
  islendi boolean NOT NULL DEFAULT false
);
CREATE INDEX stok_tutan_tasinan_giris_idx ON stok_tutan_tasinan (giris_hareket_id) WHERE NOT islendi;
