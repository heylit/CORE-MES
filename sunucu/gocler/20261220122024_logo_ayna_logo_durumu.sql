-- 4635: alınmış ve bağlı Logo fişinin Logo'daki son durumu (onay, iptal, satırların sevk ve kapanması) CORE kaydından ayrı tutulur.
-- Bütün sütunlar boş başlar; boş "Logo'da bilinmiyor" demektir. Var olan satırlar ve alınma izi değişmez.
ALTER TABLE logo_ayna
  ADD COLUMN logo_iptal boolean,
  -- Satır başına Logo durumu: [{ref, kod, miktar, sevkEdilen, kapali, iptal, durum}]; yalnız satır okunan türde dolar.
  ADD COLUMN logo_satir_durumlari jsonb CONSTRAINT logo_ayna_satir_durumlari CHECK (logo_satir_durumlari IS NULL OR jsonb_typeof(logo_satir_durumlari) = 'array'),
  -- Durumun okunduğu Logo değişme zamanı (logo_degisme ile aynı biçim); eski okuma yenisini ezmesin diye karşılaştırılır.
  ADD COLUMN logo_durum_degisme text CONSTRAINT logo_ayna_durum_degisme CHECK (logo_durum_degisme IS NULL OR logo_durum_degisme ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}$'),
  ADD COLUMN logo_durum_okuma timestamptz;
