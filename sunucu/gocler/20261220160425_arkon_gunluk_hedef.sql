-- 4640 D5 (kart 2 a): Günlük hedefin geçmiş günü sonradan değişen plan, süre ve takvimle yeniden hesaplanmaz; o gün ilk hesaplanan
-- planlanan (gün başı anlık görüntüsü) ve kesin hedef (işin ilk başlamasındaki) saklanır. Yalnız eklenir; kaynak ve iş emri başka
-- modülündür, silinen satır geçmişi bozmasın diye yabancı anahtar yoktur.
CREATE TABLE arkon_gunluk_hedef (
  id bigint GENERATED ALWAYS AS IDENTITY CONSTRAINT arkon_gunluk_hedef_pk PRIMARY KEY,
  tarih date NOT NULL,
  kaynak_tur text NOT NULL CONSTRAINT arkon_gunluk_hedef_kaynak_turu CHECK (kaynak_tur IN ('makine', 'kisi')),
  kaynak_id int NOT NULL,
  is_emri_id int NOT NULL,
  tur text NOT NULL CONSTRAINT arkon_gunluk_hedef_turu CHECK (tur IN ('planlanan', 'kesin')),
  hedef int CONSTRAINT arkon_gunluk_hedef_eksi_degil CHECK (hedef >= 0),
  neden text CONSTRAINT arkon_gunluk_hedef_neden_dolu CHECK (neden IS NULL OR btrim(neden) <> ''),
  yazildi timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT arkon_gunluk_hedef_sayi_ya_da_neden CHECK ((hedef IS NULL) = (neden IS NOT NULL)),
  CONSTRAINT arkon_gunluk_hedef_tek UNIQUE (tarih, tur, is_emri_id, kaynak_tur, kaynak_id)
);
-- Kesin hedef iş başınadır: iş gün içinde başka kaynağa geçse de geçmiş gün toplamında bir kez sayılır.
CREATE UNIQUE INDEX arkon_gunluk_hedef_kesin_tek ON arkon_gunluk_hedef (tarih, is_emri_id) WHERE tur = 'kesin';
CREATE TRIGGER arkon_gunluk_hedef_yalniz_ekleme BEFORE UPDATE OR DELETE ON arkon_gunluk_hedef
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER arkon_gunluk_hedef_bosaltma_yok BEFORE TRUNCATE ON arkon_gunluk_hedef
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();

-- Günün planlanan anlık görüntüsü alındı işareti: ilk koşu bütün planlananı tek işlemde yazar, sonraki koşular planlanana dokunmaz.
CREATE TABLE arkon_gunluk_hedef_gunu (
  tarih date CONSTRAINT arkon_gunluk_hedef_gunu_pk PRIMARY KEY,
  yazildi timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER arkon_gunluk_hedef_gunu_yalniz_ekleme BEFORE UPDATE OR DELETE ON arkon_gunluk_hedef_gunu
  FOR EACH ROW EXECUTE FUNCTION yalniz_ekleme();
CREATE TRIGGER arkon_gunluk_hedef_gunu_bosaltma_yok BEFORE TRUNCATE ON arkon_gunluk_hedef_gunu
  FOR EACH STATEMENT EXECUTE FUNCTION yalniz_ekleme();
