-- Kaynak 360 sayfası kalktı (kart 4078, kullanıcı kararı a): sayfa.kaynak-izi işlemi artık hiçbir ucu ve ekranı açmaz. Rol, kişi ek işlemi ve
-- kişi kısıtı satırlarında kalırsa yetki ekranında karşılıksız işlem olarak görünür. Silinen her satır önce yedeğe yazılır (satır jsonb olarak).
-- Geri dönüş (yalnız sayfa geri gelirse): kisiler_islem_goc_yedek'ten tablo adına göre jsonb_populate_record ile geri eklenir; sorgu kart 4078 DEVIR.md'de.
CREATE TABLE kisiler_islem_goc_yedek (
  goc text NOT NULL,
  tablo text NOT NULL CONSTRAINT kisiler_islem_goc_yedek_tablo CHECK (tablo IN ('rol_islemi', 'kisi_islemi', 'kisi_islem_kisiti')),
  satir jsonb NOT NULL,
  alindi timestamptz NOT NULL DEFAULT now()
);

INSERT INTO kisiler_islem_goc_yedek (goc, tablo, satir)
SELECT '4078', 'rol_islemi', to_jsonb(r) FROM rol_islemi r WHERE r.islem = 'sayfa.kaynak-izi';
INSERT INTO kisiler_islem_goc_yedek (goc, tablo, satir)
SELECT '4078', 'kisi_islemi', to_jsonb(k) FROM kisi_islemi k WHERE k.islem = 'sayfa.kaynak-izi';
INSERT INTO kisiler_islem_goc_yedek (goc, tablo, satir)
SELECT '4078', 'kisi_islem_kisiti', to_jsonb(k) FROM kisi_islem_kisiti k WHERE k.islem = 'sayfa.kaynak-izi';

DELETE FROM rol_islemi WHERE islem = 'sayfa.kaynak-izi';
DELETE FROM kisi_islemi WHERE islem = 'sayfa.kaynak-izi';
DELETE FROM kisi_islem_kisiti WHERE islem = 'sayfa.kaynak-izi';
