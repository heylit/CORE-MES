-- 4612 a: firmanın kısa adı proje kodunun önekidir ({YY}-{ONEK}-{SAYAC:3}, 26-ASE-001). Addan kendiliğinden önerilir, kartta elle
-- değişir, tekildir. Proje kategori kodları ve GEN kısaltma olamaz: aynı önek hem müşteriyi hem kategoriyi gösterirdi.
CREATE FUNCTION musteri_tedarikci_kisaltma_oner(p_ad text, p_haric int) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  kok text := regexp_replace(upper(translate(coalesce(p_ad, ''), 'çğıöşüâîûÇĞİÖŞÜÂÎÛ', 'cgiosuaiuCGIOSUAIU')), '[^A-Z0-9]', '', 'g');
  aday text;
  adaylar text[] := ARRAY[]::text[];
  n int;
BEGIN
  IF length(kok) < 2 THEN kok := rpad(kok, 2, 'X'); END IF;
  adaylar := adaylar || left(kok, 3);
  FOR n IN 2..9 LOOP adaylar := adaylar || (left(kok, 2) || n::text); END LOOP;
  FOR n IN 10..99 LOOP adaylar := adaylar || (left(kok, 1) || n::text); END LOOP;
  FOR n IN 10..99 LOOP adaylar := adaylar || (left(kok, 2) || n::text); END LOOP;
  FOREACH aday IN ARRAY adaylar LOOP
    IF aday NOT IN ('PRJ', 'SAT', 'ARG', 'URT', 'GAR', 'YAT', 'IDR', 'MUH', 'IKA', 'BLG', 'DIG', 'GEN')
      AND NOT EXISTS (SELECT 1 FROM musteri_tedarikci_firma f WHERE f.kisaltma = aday AND f.id IS DISTINCT FROM p_haric) THEN
      RETURN aday;
    END IF;
  END LOOP;
  RAISE EXCEPTION USING ERRCODE = 'check_violation', CONSTRAINT = 'musteri_tedarikci_firma_kisaltma_dolu',
    MESSAGE = 'Bu ad için boş kısaltma bulunamadı; kısaltmayı elle girin.';
END $$;

ALTER TABLE musteri_tedarikci_firma ADD COLUMN kisaltma text;

-- Var olan firmalar kimlik sırasıyla (eski firma kısa öneki alır).
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT id, ad FROM musteri_tedarikci_firma ORDER BY id LOOP
    UPDATE musteri_tedarikci_firma SET kisaltma = musteri_tedarikci_kisaltma_oner(r.ad, r.id) WHERE id = r.id;
  END LOOP;
  RAISE NOTICE 'musteri_tedarikci_firma: % firmaya kısaltma yazıldı', (SELECT count(*) FROM musteri_tedarikci_firma);
END $$;

ALTER TABLE musteri_tedarikci_firma
  ALTER COLUMN kisaltma SET NOT NULL,
  ADD CONSTRAINT musteri_tedarikci_firma_kisaltma_bicim CHECK (kisaltma ~ '^[A-Z0-9]{2,5}$'
    AND kisaltma NOT IN ('PRJ', 'SAT', 'ARG', 'URT', 'GAR', 'YAT', 'IDR', 'MUH', 'IKA', 'BLG', 'DIG', 'GEN'));
CREATE UNIQUE INDEX musteri_tedarikci_firma_kisaltma_tekil ON musteri_tedarikci_firma (kisaltma);

-- Kısaltma verilmeden açılan firma (kart, Logo'dan alma, toplu yükleme) öneriyi alır; tek kaynak yukarıdaki işlevdir.
CREATE FUNCTION musteri_tedarikci_kisaltma_ver() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.kisaltma IS NULL THEN NEW.kisaltma := musteri_tedarikci_kisaltma_oner(NEW.ad, NULL); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER musteri_tedarikci_kisaltma_ver BEFORE INSERT ON musteri_tedarikci_firma
  FOR EACH ROW EXECUTE FUNCTION musteri_tedarikci_kisaltma_ver();
