-- 4248 madde 3 a: web'den üretim girişi ve düzeltmesi yeni işlemdir; bugün adım yazabilen (`uretim-emirleri.adim-yaz`) her rol ve kişi alır.
-- Ekleyici göç: yalnız INSERT; kimse yetki kaybetmez, yeniden çalışırsa bir şey eklemez. Kişiden alınmış adım yazma bu işleme de geçer.
INSERT INTO rol_islemi (rol_id, islem)
SELECT r.rol_id, 'uretim-emirleri.uretim-ekle' FROM rol_islemi r WHERE r.islem = 'uretim-emirleri.adim-yaz'
ON CONFLICT (rol_id, islem) DO NOTHING;

INSERT INTO kisi_islemi (kisi_id, islem, veren_id, verildi)
SELECT k.kisi_id, 'uretim-emirleri.uretim-ekle', k.veren_id, k.verildi FROM kisi_islemi k WHERE k.islem = 'uretim-emirleri.adim-yaz'
ON CONFLICT (kisi_id, islem) DO NOTHING;

INSERT INTO kisi_islem_kisiti (kisi_id, islem, alan_id, alindi)
SELECT k.kisi_id, 'uretim-emirleri.uretim-ekle', k.alan_id, k.alindi FROM kisi_islem_kisiti k WHERE k.islem = 'uretim-emirleri.adim-yaz'
ON CONFLICT (kisi_id, islem) DO NOTHING;
