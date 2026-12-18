-- 4612 a: siparişin başlık projesi ve her kalemin projesi tutulur (tekliften gelen aynı proje sürer; kalem ayrı projede olabilir).
-- Var olan siparişler doldurulur (Risk plan 1 sırası): kalem önce kendisine bağlı emrin projesini alır (emir projesi esastır, maliyet
-- ondan yürür), emirsizse siparişin ana projesini; ikisi de yoksa boş kalır (onayda açılır). Başlık siparişin ana projesidir.
-- Proje kodları ve bağlar değişmez; yalnız yeni sütunlar yazılır.
ALTER TABLE siparisler_siparis ADD COLUMN proje_id int CONSTRAINT siparisler_siparis_proje REFERENCES projeler_proje (id);
ALTER TABLE siparisler_siparis_satiri ADD COLUMN proje_id int CONSTRAINT siparisler_siparis_satiri_proje REFERENCES projeler_proje (id);
CREATE INDEX siparisler_siparis_proje_dizini ON siparisler_siparis (proje_id) WHERE proje_id IS NOT NULL;
CREATE INDEX siparisler_siparis_satiri_proje_dizini ON siparisler_siparis_satiri (proje_id) WHERE proje_id IS NOT NULL;

-- Ana proje: ara tablodaki ana bağ, yoksa siparişe bağlı en eski proje.
UPDATE siparisler_siparis s
   SET proje_id = (SELECT ps.proje_id FROM projeler_proje_siparis ps WHERE ps.siparis_id = s.id ORDER BY ps.ana DESC, ps.proje_id LIMIT 1)
 WHERE EXISTS (SELECT 1 FROM projeler_proje_siparis ps WHERE ps.siparis_id = s.id);

UPDATE siparisler_siparis_satiri k
   SET proje_id = COALESCE(
     (SELECT e.proje_id FROM uretim_emri e WHERE e.siparis_satiri_id = k.id AND e.proje_id IS NOT NULL ORDER BY e.id DESC LIMIT 1),
     (SELECT s.proje_id FROM siparisler_siparis s WHERE s.id = k.siparis_id))
 WHERE EXISTS (SELECT 1 FROM uretim_emri e WHERE e.siparis_satiri_id = k.id AND e.proje_id IS NOT NULL)
    OR EXISTS (SELECT 1 FROM siparisler_siparis s WHERE s.id = k.siparis_id AND s.proje_id IS NOT NULL);

-- Denetim: kalemine bağlı emirleri farklı projelerde olan kalem (beklenen 0) üstüne yazılmaz, en son emrin projesi kalır; sayı bildirilir.
DO $$
DECLARE
  ayrik int;
  bos int;
BEGIN
  SELECT count(*) INTO ayrik FROM (
    SELECT e.siparis_satiri_id FROM uretim_emri e
     WHERE e.siparis_satiri_id IS NOT NULL AND e.proje_id IS NOT NULL
     GROUP BY e.siparis_satiri_id HAVING count(DISTINCT e.proje_id) > 1) x;
  SELECT count(*) INTO bos FROM siparisler_siparis_satiri WHERE proje_id IS NULL;
  RAISE NOTICE '4612: emirleri farklı projede olan kalem %, projesiz kalem % (onayda açılır)', ayrik, bos;
END $$;
