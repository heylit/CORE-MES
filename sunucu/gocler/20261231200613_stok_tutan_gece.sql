-- 5563 3b-1c: tutma kaydı her gece stokla karşılaştırılır. Yalnız ekler: boş kalabilen bir sütun ve yalnız ölçüm için iki tablo; var olan satır
-- değişmez, hiçbir kural ve sınır bunları okumaz. Ölçüm kararı verilince ikisi de düşürülebilir.

-- Kapanışta stokun bırakabileceği: lot lot, yer yer, bırakmadan önceki hesaptan; hareketler kapanışın yazdıklarıdır. Boş: kapanış hiçbir şey sormadı ya da
-- bu göçten eskidir, kayıtla karşılaştırılamaz.
ALTER TABLE stok_tutan_olayi ADD COLUMN en_cok jsonb
  CONSTRAINT stok_tutan_olayi_en_cok CHECK (en_cok IS NULL OR (olay = 'kapanis' AND jsonb_typeof(en_cok) = 'object'));

-- Girişin tutanla gelen kısmı her gece giriş giriş okunur.
CREATE INDEX stok_tutan_tasinan_gece_idx ON stok_tutan_tasinan (giris_hareket_id, cikis_hareket_id);

-- Bir gecede bir malzemenin işlenmesi. İşlenen malzemenin satırı dilimleriyle aynı işlemde yazılır: dilim ilerleyince bu sayılar yeniden bulunamaz.
CREATE TABLE stok_tutan_gece_malzeme (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  gun date NOT NULL,
  malzeme_id integer NOT NULL,
  sonuc text NOT NULL CONSTRAINT stok_tutan_gece_malzeme_sonuc CHECK (sonuc IN ('islendi', 'atlandi', 'dustu')),
  sure_ms int NOT NULL CONSTRAINT stok_tutan_gece_malzeme_sure CHECK (sure_ms >= 0),
  sayilar jsonb NOT NULL CONSTRAINT stok_tutan_gece_malzeme_sayilar CHECK (jsonb_typeof(sayilar) = 'object'),
  -- O işlemede sırası gelen kapanışlar: bırakmadan önceki dilimlerden açılacak miktar.
  kapanislar jsonb NOT NULL CONSTRAINT stok_tutan_gece_malzeme_kapanislar CHECK (jsonb_typeof(kapanislar) = 'array'),
  zaman timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX stok_tutan_gece_malzeme_idx ON stok_tutan_gece_malzeme (malzeme_id, zaman);

-- Gecenin sonucu, en son yazılır: yarıda kalan gecenin satırı yoktur.
CREATE TABLE stok_tutan_gece (
  gun date PRIMARY KEY,
  baslangic timestamptz NOT NULL,
  bitis timestamptz NOT NULL DEFAULT clock_timestamp(),
  -- ilk: karşılaştırılacak önceki gece yok. bos: bakılacak parça yok. yeniden: sunucu gün içinde yeniden başladı, yutulan hata sayısı eksik olabilir.
  -- yarim: işlenemeyen malzeme ya da yutulan hata var. farkli: açıklanamayan fark var.
  durum text NOT NULL CONSTRAINT stok_tutan_gece_durum CHECK (durum IN ('ilk', 'temiz', 'bos', 'yeniden', 'yarim', 'farkli')),
  son_hareket bigint NOT NULL,
  sayilar jsonb NOT NULL CONSTRAINT stok_tutan_gece_sayilar CHECK (jsonb_typeof(sayilar) = 'object'),
  -- Nedeni bilinen farkların satır satır adedi; ertesi gece yalnız azalabilir.
  bilinen jsonb NOT NULL CONSTRAINT stok_tutan_gece_bilinen CHECK (jsonb_typeof(bilinen) = 'object'),
  farklar jsonb NOT NULL CONSTRAINT stok_tutan_gece_farklar CHECK (jsonb_typeof(farklar) = 'array'),
  kapanislar jsonb NOT NULL CONSTRAINT stok_tutan_gece_kapanislar CHECK (jsonb_typeof(kapanislar) = 'array')
);
