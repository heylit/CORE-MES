-- 4514 b: adımın stoğa yansıyan sağlam akışı (sağlam + karar bekleyen + red). "Stoğa girişi sınırlar" ayarında adıma girenden fazla
-- sayılan parça sayımda kalır, stoğa yalnız giren kadarı yansır. Boş: yansıyan sayılanın kendisidir (bugüne kadarki her adım ve sınıra
-- hiç girmemiş adım); var olan satır değişmez.
ALTER TABLE uretim_emirleri_is_emri ADD COLUMN stoga_yansiyan int;
ALTER TABLE uretim_emirleri_is_emri ADD CONSTRAINT uretim_emirleri_is_emri_stoga_yansiyan CHECK (stoga_yansiyan IS NULL OR stoga_yansiyan >= 0);
