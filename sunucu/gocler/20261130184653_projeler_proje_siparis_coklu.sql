-- 4020 c: bir projeye birden çok sipariş bağlanır. Bağlar ara tablodadır; projeler_proje.siparis_id silinmez, "ana sipariş" olarak kalır
-- (açılış siparişi; değişmez). Var olan bağlar ana olarak kopyalanır.
CREATE TABLE projeler_proje_siparis (
  proje_id int NOT NULL CONSTRAINT projeler_proje_siparis_proje REFERENCES projeler_proje (id) ON DELETE CASCADE,
  siparis_id int NOT NULL CONSTRAINT projeler_proje_siparis_siparis REFERENCES siparisler_siparis (id),
  ana boolean NOT NULL DEFAULT false,
  ekleyen_id int CONSTRAINT projeler_proje_siparis_ekleyen REFERENCES kisi (id),
  eklenme timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT projeler_proje_siparis_tekil PRIMARY KEY (proje_id, siparis_id)
);
CREATE INDEX projeler_proje_siparis_siparis_dizini ON projeler_proje_siparis (siparis_id, proje_id);
CREATE UNIQUE INDEX projeler_proje_siparis_tek_ana ON projeler_proje_siparis (proje_id) WHERE ana;

INSERT INTO projeler_proje_siparis (proje_id, siparis_id, ana, ekleyen_id, eklenme)
SELECT id, siparis_id, true, olusturan_id, olusturma FROM projeler_proje WHERE siparis_id IS NOT NULL;

-- Ana bağ projenin sütunundan gelir: açılışta ya da siparişsiz projeye ilk sipariş eklenince (sütun boştan dolar) ara tabloya yazılır.
CREATE FUNCTION projeler_proje_ana_siparis_yaz() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.siparis_id IS NOT NULL AND (TG_OP = 'INSERT' OR OLD.siparis_id IS NULL) THEN
    INSERT INTO projeler_proje_siparis (proje_id, siparis_id, ana, ekleyen_id)
    VALUES (NEW.id, NEW.siparis_id, true, COALESCE(NEW.guncelleyen_id, NEW.olusturan_id))
    ON CONFLICT ON CONSTRAINT projeler_proje_siparis_tekil DO UPDATE SET ana = true;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER projeler_proje_ana_siparis_yaz AFTER INSERT OR UPDATE OF siparis_id ON projeler_proje
  FOR EACH ROW EXECUTE FUNCTION projeler_proje_ana_siparis_yaz();

-- PRJ-07 (4020 c gevşetti): ana sipariş değişmez ve silinmez; yalnız siparişsiz projede boştan dolabilir.
CREATE OR REPLACE FUNCTION projeler_proje_siparis_degismez() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.siparis_id IS NOT NULL AND NEW.siparis_id IS DISTINCT FROM OLD.siparis_id THEN
    RAISE EXCEPTION USING ERRCODE = 'check_violation', CONSTRAINT = 'projeler_proje_siparis_degismez',
      MESSAGE = 'Projenin bağlı olduğu sipariş değişmez.';
  END IF;
  RETURN NEW;
END $$;

-- Ana bağ ara tablodan çıkarılamaz (çıkarma yalnız sonradan eklenen siparişler içindir); proje silinirse bağlar birlikte gider.
CREATE FUNCTION projeler_proje_siparis_ana_silinmez() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.ana AND EXISTS (SELECT 1 FROM projeler_proje WHERE id = OLD.proje_id AND siparis_id = OLD.siparis_id) THEN
    RAISE EXCEPTION USING ERRCODE = 'check_violation', CONSTRAINT = 'projeler_proje_siparis_ana_silinmez',
      MESSAGE = 'Projenin ana siparişi çıkarılamaz.';
  END IF;
  RETURN OLD;
END $$;
CREATE TRIGGER projeler_proje_siparis_ana_silinmez BEFORE DELETE ON projeler_proje_siparis
  FOR EACH ROW EXECUTE FUNCTION projeler_proje_siparis_ana_silinmez();

-- Bağın kimliği değişmez; ana işaret yalnız projenin sütunuyla eşleşir (sütundan gelen tetikleyici yazar, elle kaldırılamaz).
CREATE FUNCTION projeler_proje_siparis_degismez_bag() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.proje_id IS DISTINCT FROM OLD.proje_id OR NEW.siparis_id IS DISTINCT FROM OLD.siparis_id
     OR NEW.ana IS DISTINCT FROM EXISTS (SELECT 1 FROM projeler_proje WHERE id = NEW.proje_id AND siparis_id = NEW.siparis_id) THEN
    RAISE EXCEPTION USING ERRCODE = 'check_violation', CONSTRAINT = 'projeler_proje_siparis_degismez_bag',
      MESSAGE = 'Proje sipariş bağı değişmez; ana işaret projenin ana siparişinden gelir.';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER projeler_proje_siparis_degismez_bag BEFORE UPDATE ON projeler_proje_siparis
  FOR EACH ROW EXECUTE FUNCTION projeler_proje_siparis_degismez_bag();
