-- 4612 a: teklif kaydedilince müşteri projesi kendiliğinden açılır; başlığın projesi ve her kalemin projesi tutulur. Kalem ayrı bir
-- projeye bağlanabilir (aynı müşterinin projesi; kural sunucuda). Eski tekliflerde proje yoktu: sütunlar boş kalır, veri yazılmaz.
ALTER TABLE siparisler_teklif ADD COLUMN proje_id int CONSTRAINT siparisler_teklif_proje REFERENCES projeler_proje (id);
ALTER TABLE siparisler_teklif_satiri ADD COLUMN proje_id int CONSTRAINT siparisler_teklif_satiri_proje REFERENCES projeler_proje (id);
CREATE INDEX siparisler_teklif_proje_dizini ON siparisler_teklif (proje_id) WHERE proje_id IS NOT NULL;
CREATE INDEX siparisler_teklif_satiri_proje_dizini ON siparisler_teklif_satiri (proje_id) WHERE proje_id IS NOT NULL;
