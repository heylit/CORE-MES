-- 4422/4419 senkron (S0): Logo'daki talep, sipariş ve teklifin aynası. Logo fişi başına tek satır: CORE'a alınan (CORE kaydıyla) ya da
-- eşleşme bekleyen "salt" (listede salt okunur görünür, sayılara girmez), çift sayım şüphesiyle "bekliyor", okunamayan "hata".
-- Yeni, boş tablolar; dolu tabloya dokunmaz.
CREATE TABLE logo_ayna (
  id int GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tur text NOT NULL CONSTRAINT logo_ayna_tur CHECK (tur IN ('satis-siparisi', 'satis-teklifi', 'satin-alma-siparisi', 'satin-alma-talebi')),
  -- Logo kayıt no dönem tablosunda tekildir (dönem tabloları ayrı); firma ve dönem anahtara girer.
  firma int NOT NULL CONSTRAINT logo_ayna_firma CHECK (firma > 0),
  donem int NOT NULL CONSTRAINT logo_ayna_donem CHECK (donem > 0),
  logo_kayit_no bigint NOT NULL CONSTRAINT logo_ayna_ref CHECK (logo_kayit_no > 0),
  logo_no text NOT NULL CONSTRAINT logo_ayna_no CHECK (btrim(logo_no) <> '' AND length(logo_no) <= 64),
  tarih date NOT NULL,
  cari_kodu text CONSTRAINT logo_ayna_cari CHECK (cari_kodu IS NULL OR (btrim(cari_kodu) <> '' AND length(cari_kodu) <= 64)),
  cari_adi text CONSTRAINT logo_ayna_cari_adi CHECK (cari_adi IS NULL OR (btrim(cari_adi) <> '' AND length(cari_adi) <= 200)),
  -- Net tutar ve para birimi; cevapta yalnız fiyat görebilene gösterilir.
  net numeric,
  para_birimi text CONSTRAINT logo_ayna_para CHECK (para_birimi IS NULL OR (btrim(para_birimi) <> '' AND length(para_birimi) <= 8)),
  logo_durumu smallint,
  -- Logo'daki satırlar (okunduğu hali); eşleşme her turda buradan yeniden değerlendirilir.
  satirlar jsonb NOT NULL DEFAULT '[]' CONSTRAINT logo_ayna_satirlar CHECK (jsonb_typeof(satirlar) = 'array'),
  -- Türe özgü başlık alanları (ödeme, teslim, referans gibi); CORE'da açarken türün kaydı okur.
  ek jsonb NOT NULL DEFAULT '{}' CONSTRAINT logo_ayna_ek CHECK (jsonb_typeof(ek) = 'object'),
  -- Logo'nun değişme zamanı, Logo sunucusunun yerel saati, bölge bilgisi yok: yalnız imleç karşılaştırması için metin.
  logo_degisme text CONSTRAINT logo_ayna_degisme CHECK (logo_degisme IS NULL OR logo_degisme ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}$'),
  durum text NOT NULL CONSTRAINT logo_ayna_durum CHECK (durum IN ('salt', 'bekliyor', 'alindi', 'hata')),
  nedenler text[] NOT NULL DEFAULT '{}',
  -- Alınan fişin CORE kaydı (sahibi modülün kimliği ve numarası); yalnız "alindi"da dolu.
  core_id int CONSTRAINT logo_ayna_core_id CHECK (core_id IS NULL OR core_id > 0),
  core_no text CONSTRAINT logo_ayna_core_no CHECK (core_no IS NULL OR (btrim(core_no) <> '' AND length(core_no) <= 64)),
  ilk_gorulme timestamptz NOT NULL,
  son_deneme timestamptz NOT NULL,
  alinma timestamptz,
  CONSTRAINT logo_ayna_tekil UNIQUE (tur, firma, donem, logo_kayit_no),
  CONSTRAINT logo_ayna_alinan CHECK ((durum = 'alindi') = (core_id IS NOT NULL AND core_no IS NOT NULL AND alinma IS NOT NULL))
);
-- Şerit ve listeler: türün salt ve bekleyen satırları, son alınanlar.
CREATE INDEX logo_ayna_tur_dizin ON logo_ayna (tur, durum, son_deneme DESC, id DESC);

-- Tür başına imleç: yeni kayıtlar (son_ref; dönem değişince sıfırdan), değişenler (degisme + degisme_ref), günlük tam okuma, son tur ve son hata.
CREATE TABLE logo_ayna_imlec (
  tur text PRIMARY KEY CONSTRAINT logo_ayna_imlec_tur CHECK (tur IN ('satis-siparisi', 'satis-teklifi', 'satin-alma-siparisi', 'satin-alma-talebi')),
  firma int CONSTRAINT logo_ayna_imlec_firma CHECK (firma IS NULL OR firma > 0),
  donem int CONSTRAINT logo_ayna_imlec_donem CHECK (donem IS NULL OR donem > 0),
  son_ref bigint NOT NULL DEFAULT 0 CONSTRAINT logo_ayna_imlec_ref CHECK (son_ref >= 0),
  degisme text CONSTRAINT logo_ayna_imlec_degisme CHECK (degisme IS NULL OR degisme ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}$'),
  degisme_ref bigint NOT NULL DEFAULT 0 CONSTRAINT logo_ayna_imlec_degisme_ref CHECK (degisme_ref >= 0),
  son_tam_okuma timestamptz,
  son_tur timestamptz,
  son_hata text CONSTRAINT logo_ayna_imlec_hata CHECK (son_hata IS NULL OR length(son_hata) <= 500)
);
