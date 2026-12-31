-- Kalite yedeğini geri yükleme ucu kalktı (kart 5364): sistem yedeği kalite kayıtlarını ve dosyalarını zaten alır. İşlem rol, kişi ek işlemi ve
-- kişi kısıtı satırlarında kalırsa yetki ekranında karşılıksız işlem olarak görünür. Silinen her satır önce yedeğe yazılır (satır jsonb olarak).
-- Geri dönüş: kisiler_islem_goc_yedek'ten goc = '5364' satırları tablo adına göre jsonb_populate_record ile geri eklenir.
INSERT INTO kisiler_islem_goc_yedek (goc, tablo, satir)
SELECT '5364', 'rol_islemi', to_jsonb(x) FROM rol_islemi x WHERE x.islem = 'kalite-merkezi.geri-yukle';
INSERT INTO kisiler_islem_goc_yedek (goc, tablo, satir)
SELECT '5364', 'kisi_islemi', to_jsonb(x) FROM kisi_islemi x WHERE x.islem = 'kalite-merkezi.geri-yukle';
INSERT INTO kisiler_islem_goc_yedek (goc, tablo, satir)
SELECT '5364', 'kisi_islem_kisiti', to_jsonb(x) FROM kisi_islem_kisiti x WHERE x.islem = 'kalite-merkezi.geri-yukle';

DELETE FROM rol_islemi WHERE islem = 'kalite-merkezi.geri-yukle';
DELETE FROM kisi_islemi WHERE islem = 'kalite-merkezi.geri-yukle';
DELETE FROM kisi_islem_kisiti WHERE islem = 'kalite-merkezi.geri-yukle';
