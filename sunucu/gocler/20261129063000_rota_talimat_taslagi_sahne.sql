-- 3846 dilim 1b (Talimat Stüdyosu tek kayıt): taslağın 3B sahnesi taslakla birlikte tutulur; "Yayınla" onu yeni talimat sürümünün
-- ilk sahne sürümü olarak rota_talimat_sahnesi'ne yazar. Yalnız sütun eklenir; boş olabilir (sahnesiz taslak), eski satırlar boş kalır.
-- Biçimi ({ modelRevizyonId, adimlar }) servis ve kurallar denetler; tablo yalnız nesne olduğunu ve boyunu sınırlar.
ALTER TABLE rota_talimat_taslagi
  ADD COLUMN sahne jsonb
    CONSTRAINT rota_talimat_taslagi_sahne_nesne CHECK (sahne IS NULL OR (jsonb_typeof(sahne) = 'object' AND pg_column_size(sahne) <= 262144));
